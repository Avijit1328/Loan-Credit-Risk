"""Generate a reproducible teaching dataset and fit two baseline models."""

import numpy as np
from sklearn.cluster import KMeans
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

SEED = 42
FIELDS = {
    "credit_score": (300, 850),
    "annual_income": (10_000, 250_000),
    "loan_amount": (1_000, 75_000),
    "debt_to_income": (0, 75),
    "loan_term": (12, 60),
}
EXAMPLE = {
    "credit_score": 650,
    "annual_income": 56_000,
    "loan_amount": 15_000,
    "debt_to_income": 32,
    "loan_term": 36,
}
SEGMENT_COLUMNS = [1, 2, 3]
SEGMENT_NAMES = ("Lower income", "Mid income", "Higher income")
MODERATE_THRESHOLD = 15
REVIEW_THRESHOLD = 0.35


def generate_loans(size=2_000):
    rng = np.random.default_rng(SEED)
    groups = rng.choice(3, size, p=[0.29, 0.44, 0.27])

    def draw(means, spread, low, high):
        values = rng.normal(np.array(means)[groups], spread, size)
        return values.clip(low, high)

    scores = draw([605, 665, 734], 53, 300, 850).round()
    incomes = (draw([34_000, 66_000, 115_000], 11_000, 10_000, 250_000) / 100).round() * 100
    amounts = (draw([9_500, 18_000, 30_000], 5_500, 1_000, 75_000) / 100).round() * 100
    debt = draw([45, 30, 19], 8, 0, 75).round(1)
    terms = rng.choice([12, 24, 36, 48, 60], size, p=[0.08, 0.19, 0.39, 0.23, 0.11])

    log_odds = (
        -1.50
        + 0.92 * (660 - scores) / 70
        + 0.62 * (debt - 30) / 12
        + 0.55 * (amounts / incomes - 0.28) / 0.25
        + 0.24 * (terms - 36) / 12
        + rng.normal(0, 0.45, size)
    )
    probability = 1 / (1 + np.exp(-log_odds))
    defaulted = (rng.random(size) < probability).astype(int)
    return np.column_stack([scores, incomes, amounts, debt, terms]), defaulted


class LoanStudy:
    def __init__(self):
        self.loans, self.defaulted = generate_loans()
        training, test = train_test_split(
            np.arange(len(self.loans)), test_size=0.25, random_state=SEED,
            stratify=self.defaulted,
        )
        self.test_rows = set(test)
        self.risk_model = make_pipeline(StandardScaler(), LogisticRegression())
        self.segment_model = make_pipeline(
            StandardScaler(), KMeans(n_clusters=3, n_init=20, random_state=SEED)
        )
        with threadpool_limits(limits=1):
            self.risk_model.fit(self.loans[training], self.defaulted[training])
            self.segment_model.fit(self.loans[training][:, SEGMENT_COLUMNS])
            assignments = self.segment_model.predict(self.loans[:, SEGMENT_COLUMNS])
        scaler = self.segment_model.named_steps["standardscaler"]
        kmeans = self.segment_model.named_steps["kmeans"]
        centers = scaler.inverse_transform(kmeans.cluster_centers_)
        self.segment_ids = np.argsort(centers[:, 0]).tolist()

        actual = self.defaulted[test]
        probabilities = self.risk_model.predict_proba(self.loans[test])[:, 1]
        predictions = np.round(100 * probabilities, 1) >= 100 * REVIEW_THRESHOLD
        self.metrics = {
            "auc": roc_auc_score(actual, probabilities),
            "accuracy": accuracy_score(actual, predictions),
            "rows": len(test),
            "matrix": confusion_matrix(actual, predictions, labels=[0, 1]).tolist(),
        }
        self.segments = []
        for name, cluster_id in zip(SEGMENT_NAMES, self.segment_ids):
            members = assignments == cluster_id
            self.segments.append({
                "name": name,
                "count": int(members.sum()),
                "share": 100 * members.mean(),
                "income": self.loans[members, 1].mean(),
                "amount": self.loans[members, 2].mean(),
                "debt": self.loans[members, 3].mean(),
                "default_rate": 100 * self.defaulted[members].mean(),
            })

    def score_bands(self):
        scores = self.loans[:, 0]
        bands = []
        for low, high in [(300, 549), (550, 599), (600, 649), (650, 699), (700, 749), (750, 850)]:
            members = (scores >= low) & (scores <= high)
            bands.append({
                "label": f"{low}–{high}",
                "count": int(members.sum()),
                "rate": round(100 * self.defaulted[members].mean(), 1),
            })
        return bands

    def assess(self, profile):
        row = np.array([[profile[field] for field in FIELDS]])
        probability = float(np.round(100 * self.risk_model.predict_proba(row)[0, 1], 1))
        cluster_id = self.segment_model.predict(row[:, SEGMENT_COLUMNS])[0]
        if probability >= 100 * REVIEW_THRESHOLD:
            risk = "Higher"
        elif probability >= MODERATE_THRESHOLD:
            risk = "Moderate"
        else:
            risk = "Lower"
        return {
            "probability": probability,
            "risk": risk,
            "segment": SEGMENT_NAMES[self.segment_ids.index(cluster_id)],
        }

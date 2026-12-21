import os
import joblib
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, accuracy_score
from xgboost import XGBClassifier
from features import extract_url_features, FEATURE_NAMES

# Starter labeled dataset (0 = Safe, 1 = Phishing/Fraud)
# Note: Later we can swap this with a larger Kaggle/PhishTank CSV!
SAFE_URLS = [
    "https://www.google.com/search?q=python",
    "https://github.com/torvalds/linux",
    "https://stackoverflow.com/questions",
    "https://developer.mozilla.org/en-US/docs/Web",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://en.wikipedia.org/wiki/Machine_learning",
    "https://www.amazon.in/dp/B09G9FPHY6",
    "https://www.linkedin.com/in/example",
    "https://docs.python.org/3/library/index.html",
    "https://reactjs.org/docs/getting-started.html",
    "https://www.apple.com/in/macbook-air/",
    "https://www.microsoft.com/en-in",
    "https://www.netflix.com/browse",
    "https://www.spotify.com/in-en/",
    "https://dtu.ac.in/",
    "https://www.reddit.com/r/programming/",
    "https://medium.com/tag/software-engineering",
    "https://fastapi.tiangolo.com/tutorial/",
    "https://vercel.com/dashboard",
    "https://render.com/docs",
    "https://www.cloudflare.com/learning/",
    "https://www.mongodb.com/docs/",
    "https://nodejs.org/en/docs",
    "https://redis.io/docs/latest/",
]

PHISHING_URLS = [
    "http://192.168.1.45/login-verify/account",
    "http://paypal-secure-update.xyz/signin",
    "http://free-gift-card-claim.tk/prize",
    "http://bank-account-suspended-verify.top/login",
    "https://apple-id-verify-now.click/secure/update",
    "http://google.com@evil-login.gq/account",
    "http://amazon-prize-winner-2026.loan/claim",
    "http://meta-wallet-restore.ml/verify-12345",
    "http://netflix-billing-update-urgent.cf/signin",
    "http://103.44.12.9/bank-login/secure",
    "https://login-microsoft-support-alert.zip/update",
    "http://free-nitro-discord-gift.ga/claim-now",
    "http://sbi-kyc-update-account.xyz/login.php",
    "http://hdfc-bank-verify-9988.top/secure",
    "http://secure-paypal-login-check.work/account",
    "http://instagram-verify-badge-free.click/signin",
    "http://steam-free-skins-2026.gq/login",
    "http://whatsapp-gold-download-update.tk/free",
    "http://paytm-cashback-prize-claim.xyz/wallet",
    "http://icloud-account-locked-verify.loan/reset",
    "http://45.77.89.102/secure/bank/verify",
    "http://coinbase-wallet-suspended-alert.top/login",
    "http://bit.ly-fake-google-signin.cf/verify",
    "http://flipkart-big-billion-free-iphone.ga/prize",
]

# Build dataset DataFrame
urls = SAFE_URLS + PHISHING_URLS
labels = [0] * len(SAFE_URLS) + [1] * len(PHISHING_URLS)

rows = [extract_url_features(u) for u in urls]
df = pd.DataFrame(rows, columns=FEATURE_NAMES)
df['label'] = labels

X = df[FEATURE_NAMES]
y = df['label']

# Train/Test split (80/20)
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.25, random_state=42, stratify=y
)

# Train XGBoost Classifier
model = XGBClassifier(
    n_estimators=100,
    max_depth=4,
    learning_rate=0.1,
    eval_metric='logloss',
    random_state=42
)
model.fit(X_train, y_train)

# Evaluate
y_pred = model.predict(X_test)
print("\n=== NovaSearch AI — Fraud Model Evaluation ===")
print(f"Accuracy: {accuracy_score(y_test, y_pred) * 100:.2f}%")
print(classification_report(y_test, y_pred, target_names=['SAFE', 'PHISHING']))

# Save trained model
out_path = os.path.join(os.path.dirname(__file__), 'fraud_model.joblib')
joblib.dump(model, out_path)
print(f"Model saved to: {out_path}")

# Quick sanity test on unseen URLs
test_samples = [
    "https://github.com/openai/whisper",
    "http://verify-your-bank-account-now.xyz/login",
]
print("\n=== Unseen URL Tests ===")
for u in test_samples:
    feats = pd.DataFrame([extract_url_features(u)], columns=FEATURE_NAMES)
    prob = model.predict_proba(feats)[0][1]
    verdict = "PHISHING" if prob >= 0.5 else "SAFE"
    print(f"{u}  -->  {verdict} (risk: {prob * 100:.1f}%)")

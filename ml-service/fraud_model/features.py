import math
import re
from urllib.parse import urlparse

SUSPICIOUS_TLDS = {'.xyz', '.top', '.zip', '.click', '.loan', '.gq', '.tk', '.ml', '.cf', '.ga', '.work'}
PHISHING_KEYWORDS = ['login', 'verify', 'update', 'bank', 'secure', 'account', 'suspended', 'prize', 'free', 'nitro', 'gift', 'signin', 'wallet']

def shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    freq = {ch: s.count(ch) for ch in set(s)}
    length = len(s)
    return -sum((count / length) * math.log2(count / length) for count in freq.values())

def extract_url_features(url: str) -> list:
    if not url.startswith(('http://', 'https://')):
        url = 'http://' + url

    parsed = urlparse(url)
    host = (parsed.hostname or '').lower()
    path = (parsed.path or '').lower()
    full = url.lower()

    url_length = len(full)
    host_length = len(host)
    is_https = 1 if parsed.scheme == 'https' else 0
    num_dots = host.count('.')
    num_hyphens = full.count('-')
    num_digits = sum(c.isdigit() for c in full)
    has_ip = 1 if re.fullmatch(r'\d{1,3}(\.\d{1,3}){3}', host) else 0
    has_at_symbol = 1 if '@' in full else 0
    has_suspicious_tld = 1 if any(host.endswith(tld) for tld in SUSPICIOUS_TLDS) else 0
    keyword_hits = sum(1 for kw in PHISHING_KEYWORDS if kw in full)
    entropy = shannon_entropy(host + path)

    return [
        url_length,
        host_length,
        is_https,
        num_dots,
        num_hyphens,
        num_digits,
        has_ip,
        has_at_symbol,
        has_suspicious_tld,
        keyword_hits,
        round(entropy, 4),
    ]

FEATURE_NAMES = [
    'url_length',
    'host_length',
    'is_https',
    'num_dots',
    'num_hyphens',
    'num_digits',
    'has_ip',
    'has_at_symbol',
    'has_suspicious_tld',
    'keyword_hits',
    'entropy',
]

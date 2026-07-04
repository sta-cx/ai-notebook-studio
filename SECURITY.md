# Security Policy

AI Notebook Studio is intended for local use or trusted self-hosting.

The application can store API keys, WeChat credentials, and image generation keys in the local PostgreSQL database. It does not include user authentication yet, so do not expose the app directly to the public internet.

Recommended production hardening:

- Put the app behind authentication.
- Serve it only over HTTPS.
- Restrict database and application network access.
- Store secrets in a managed secret store when possible.
- Rotate any credential that may have been exposed in logs, screenshots, or issue reports.

Please report security issues privately to the repository maintainer.

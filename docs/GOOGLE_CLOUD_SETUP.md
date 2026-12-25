# Google Cloud & OAuth Setup Guide (Developer Side)

Ordinary Masar students and administrators do **not** need to configure Google Cloud Console to use daily features or repair missing permissions inside Masar. This document lists the one-time developer-side configuration that cannot be changed from inside the repository.

## 1. Enable Required APIs
In the Google Cloud Console for your Firebase / Masar project:
1. Open **APIs & Services → Library**.
2. Enable **Google Drive API** (`drive.googleapis.com`).
3. Confirm **Firebase Hosting API** (`firebasehosting.googleapis.com`) is enabled if you use the built-in Mobile PWA deployer.

## 2. Minimal OAuth Scopes (Least Privilege)
Masar requests only the minimum scopes required for each action:
- Google Drive catalog upload: `https://www.googleapis.com/auth/drive.file`
  - Grants access **only** to files and folders created by Masar (`Masar Catalog PDFs`).
  - Does **not** request access to the rest of the user's Google Drive.
- Mobile PWA direct deploy (owner only): `https://www.googleapis.com/auth/firebase.hosting`

Masar verifies actual granted scopes at runtime using Google's `https://oauth2.googleapis.com/tokeninfo` endpoint rather than assuming consent succeeded.

## 3. OAuth Consent Screen & Production Readiness
1. Open **APIs & Services → OAuth consent screen**.
2. Set app name (`Masar` / `مسار`), support email, and privacy policy URL.
3. Add `https://www.googleapis.com/auth/drive.file` under **Data Access / Scopes**.
4. While in **Testing** mode, add administrator Google accounts under **Test users**.
5. For wider public production release, submit the consent screen for Google verification (note: `drive.file` is a non-sensitive/recommended scope, making verification significantly simpler than full Drive access).

## 4. Authorized Origins & Redirect URIs
- Under **Firebase Authentication → Settings → Authorized domains**, ensure `localhost` is listed (default).
- For the local helper page (`http://localhost:47821/cloud-login`), Masar redirects `127.0.0.1` to `localhost` automatically and validates every OAuth callback using a single-use CSRF `state` token (`hmac.compare_digest`).

## 5. Desktop Binary Self-Update Limitation
Masar does **not** ship an automated binary self-updater because there is no signed remote update server/CDN configured for the desktop executable. The **Updates** screen compares the local build against the live Mobile PWA `version.json` and links to GitHub Releases for manual desktop updates.

## 6. Verification Limitations
Automated CI/local tests use mocked Google `tokeninfo`, Drive v3 REST, and Firebase Secure Token responses. End-to-end verification against live Google Cloud OAuth servers requires a real administrator Google account with the Drive API enabled.

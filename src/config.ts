/**
 * Google sign-in (see docs/google-setup.md). The OAuth client ID is public (it is sent to every visitor's browser
 * anyway), so it is fine to keep it in the repository. Empty = Google sign-in isn't set up; local mode still works.
 */
export const GOOGLE_CLIENT_ID = '';

/** Sites the client ID allows sign-in from (its "Authorised JavaScript origins" in Google Cloud). */
export const GOOGLE_ORIGINS = ['https://omershaul8.github.io', 'http://localhost:5173'];

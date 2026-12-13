/**
 * Google sign-in (see docs/google-setup.md). The OAuth client ID is public (it is sent to every visitor's browser
 * anyway), so it is fine to keep it in the repository. Empty = Google sign-in isn't set up; local mode still works.
 */
export const GOOGLE_CLIENT_ID = '107231088083-4nfi36d9labsmld98bhh2p1fk7h7tq1h.apps.googleusercontent.com';

/** Sites the client ID allows sign-in from (its "Authorised JavaScript origins" in Google Cloud). */
export const GOOGLE_ORIGINS = [
  'https://battlegrounds-vtt.web.app',
  'https://battlegrounds-vtt.firebaseapp.com',
  'https://omershaul8.github.io',
  'http://localhost:5173',
];

/**
 * Firebase, used only for remote play: players' browsers meet the DM's there, then connect directly
 * (see docs/firebase-setup.md). These values are public too. Empty apiKey = remote play isn't set up.
 */
export const FIREBASE = {
  apiKey: 'AIzaSyD0uzEhRz_6dwxJco4PmvWeJvpoO917ED4',
  authDomain: 'battlegrounds-517410.firebaseapp.com',
  databaseURL: 'https://battlegrounds-517410-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'battlegrounds-517410',
  appId: '1:107231088083:web:6c3c55122e0713e7b2f326',
};

# Setting up Firebase for remote players

Remote play needs a small Firebase project: players' browsers meet the DM's browser there, then link directly to it.
Firebase also relays the game for the few players whose network blocks direct links. It takes about 10 minutes, and
uses the free **Spark** plan, so **no card is needed**. Its limits are hard caps, not bills: at worst a player can't
connect, and you are never charged.

You only do this once, for the website. Players and other DMs don't need to do anything.

## 1. Add Firebase to your Google Cloud project

1. Open <https://console.firebase.google.com> and sign in with the Google account that made the Google sign-in
   project (see `google-setup.md`). It works on a phone too: the menu is behind the ☰ button at the top left.
2. On the welcome page click **Create a new Firebase project**. Don't type a name. Instead, at the bottom of that
   page, click **Add Firebase to Google Cloud project**, pick your existing project (the one with the OAuth client)
   and continue. This can't be undone later, which is harmless here. A brand-new project also works if the link
   isn't there.
3. Accept the Firebase terms. On the next screens, switch **Gemini / AI assistance** and **Google Analytics** off
   (neither is needed), then **Continue** / **Add Firebase**. Keep the free **Spark** plan, and don't add a card.
4. You land on the project's overview page.

## 2. Turn on anonymous sign-in

Players never make accounts; each browser tab gets an invisible anonymous id, which the security rules use.

1. Left menu (☰ on a phone): **Security › Authentication**. In older layouts it's **Build › Authentication**.
   If you can't find it, type "Authentication" in the search box at the top.
2. Click **Get started** (first time only).
3. **Sign-in method** tab › **Add new provider** › **Anonymous** › switch **Enable** on › **Save**.
4. **Settings** tab › **Authorized domains** › **Add domain** › type `omershaul8.github.io` › **Add**.
   `localhost` is already in the list.

## 3. Create the Realtime Database

Use the **Realtime Database**, not *Firestore*; they're two different products.

1. Left menu: **Databases & Storage › Realtime Database**. In older layouts it's **Build › Realtime Database**, or
   search "Realtime Database".
2. **Create Database** › pick a location near your players (e.g. *Belgium (europe-west1)* or
   *United States (us-central1)*) › **Next** › choose **Start in locked mode** › **Enable**.
3. Open the **Rules** tab. Delete everything in the editor, paste the contents of
   [`database.rules.json`](../database.rules.json) from this repository, and click **Publish**.
   The rules let only the DM change their game, let each player touch only their own entries, and cap message sizes.
   (Pasting a long text is easier on a computer. I can also send you the text in the chat to copy.)
4. Go back to the **Data** tab. Copy the address at the top, like `https://….firebaseio.com/` or
   `https://….firebasedatabase.app/`. That's the `databaseURL`.

## 4. Register the website and copy its settings

1. Click the gear ⚙ next to **Project Overview** (top of the left menu) › **Project settings** › **General** tab.
2. Scroll to **Your apps** › click the web icon **`</>`**.
3. App nickname: `Battlegrounds`. Leave **Also set up Firebase Hosting** unticked. Click **Register app**.
4. Firebase shows a `firebaseConfig` block with values like these. Send me these five values (they are public,
   like the OAuth client ID, and are safe to put in the repository):

   ```js
   apiKey: "…",
   authDomain: "….firebaseapp.com",
   databaseURL: "https://…firebaseio.com",   // or …firebasedatabase.app
   projectId: "…",
   appId: "1:…:web:…",
   ```

   If `databaseURL` is missing from the block, use the address from step 3.4. You can see the block again later
   under ⚙ › **Project settings** › **General** › **Your apps** › **SDK setup and configuration** › **Config**.

They go into `src/config.ts` (`FIREBASE`). Until then, choosing **Remote players** shows "Remote play isn't set up on
this site yet", and the other modes work as before.

## 5. The website on Firebase Hosting (https://battlegrounds-vtt.web.app)

The site is also published on Firebase Hosting, at an address without the GitHub username. Use plain **Hosting**,
not *App Hosting* (that one needs the paid plan).

1. Left menu: **Hosting & Serverless › Hosting** (older layouts: **Build › Hosting**) › **Get started**. The wizard
   shows command-line steps (install the Firebase CLI, `firebase init`, `firebase deploy`); skip them with **Next**:
   GitHub does those.
2. On the Hosting page: **Add another site** › name `battlegrounds-vtt` (done).
3. The deploy key, so GitHub can publish (best on a computer):
   1. <https://console.cloud.google.com/iam-admin/serviceaccounts>, project **battlegrounds-517410**.
   2. **+ Create service account** › name `github-deploy` › **Create and continue** › roles **Firebase Hosting Admin**,
      **Cloud Run Viewer** and **API Keys Viewer** › **Done**.
   3. Open the new account › **Keys** › **Add key › Create new key › JSON** › **Create** (a `.json` file downloads).
   4. GitHub › the repository › **Settings › Secrets and variables › Actions › New repository secret**: name
      `FIREBASE_SERVICE_ACCOUNT`, value = the whole `.json` file › **Add secret**. Then delete the downloaded file.
      Never paste it anywhere else: it's a password.
4. Allow sign-in from the new address:
   - Firebase: **Security › Authentication › Settings › Authorized domains › Add domain** › `battlegrounds-vtt.web.app`.
   - Google Cloud (Google sign-in): <https://console.cloud.google.com/apis/credentials>, project of the OAuth client ›
     the **Web client** › **Authorised JavaScript origins › + Add URI** › `https://battlegrounds-vtt.web.app` › **Save**.

Every push to `main` then deploys to both GitHub Pages and Firebase Hosting (the "firebase" job of the
"Deploy to GitHub Pages" workflow; it is skipped with a warning while the secret is missing).

## Later, before opening the site to the public

- **App Check** (free): **Build › App Check**, register the web app with **reCAPTCHA v3**, then enforce it for the
  Realtime Database. This stops other sites or scripts from using your database. Tell me the site key and I'll add
  it to the app first. Enforce it only after that, or remote play stops working.
- Watch usage under **Realtime Database › Usage**. On the free plan the limits are 100 simultaneous connections
  and 10 GB of downloads a month. Players linked directly to the DM leave the database after joining, so normally
  only DMs (one connection each) and relayed players count.

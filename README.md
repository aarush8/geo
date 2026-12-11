# Meridian

Meridian is a local geography trainer for learning to identify countries on a map.

## Run locally

Use Node.js 18 or later. From this directory run:

```sh
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The app uses bundled maps and fonts and requires no package install or internet connection. Plans, country progress, and the current practice session are saved in browser storage. Use the same browser profile and address when reopening Meridian. Clearing the browser’s site data clears that saved progress.

## Practice and plans

Start daily practice from **Today**, or open **Continents** to study a single deck. You’ll review countries that are due, see the names and locations of new countries, then recall their names from the map. A small, unambiguous typo counts as correct. If you guess a different country, the map shows your guess in red and the answer in green. A missed answer gets one retry in the same session.

Drag the practice map to pan. Use the map buttons, mouse wheel, or a two-finger pinch to zoom. With the map focused, use the arrow keys to pan, + and − to zoom, and Home to reset. Drag the grip below the map to resize it. Double-click the grip or press Home on it to reset the height.

Open **Explore** to use the map outside a practice session. The map wraps east and west like the practice map. On desktop, click for a temporary label or right-click to pin or unpin it. On mobile, tap to pin or press and hold for a preview. Open **Map options** on mobile to find places, change layers, or clear pins. Explore uses Natural Earth’s named subdivisions, including Martinique and French Guiana. Pins stay saved in this browser. [Natural Earth map subunits](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-details/)

Use **Features** to study the five oceans, 50 U.S. states, or selected seas, gulfs, and major lakes. Each deck has its own review queue and progress. In Explore, **Countries** includes separately mapped places such as Kosovo and Somaliland alongside the 195 places in the country decks. Enable **Regions & territories** to see local names such as Martinique and Republika Srpska. Search and map selection follow the visible layers. Pins from hidden layers reappear when those layers are enabled again.

Open **Quiz** to test all countries, one continent, or any feature deck. Short quizzes favor places due for review, and full quizzes ask each place once. The score counts first answers, including corrected typos. A skip shows the answer and counts as a miss. **Quiz missed places** starts a new round with just the places missed in the last completed quiz. Quiz answers update the same cards used by daily practice and study plans. Misses come back for review, and early correct answers keep their review dates. Quiz activity and scores are included in the raw data export.

Choose **Quiz → Applied geography** to practice overland routes, shipping, and regional connections. Choose **Multi-step only** for questions that require a sequence of places. Type the missing names in order, separated by commas. Each scenario explains the answer and links to a geographic reference. Short rounds prioritize scenarios due for review, then new scenarios. **Retry missed scenarios** reviews only the misses from the last completed round. Scenario progress is saved in the browser alongside regular study progress.

On mobile, interactive maps fill the available screen. In practice and quizzes, tap the answer field once. Correct answers advance after a short pause, and after a miss you can press **Go** again to continue with the keyboard still open. On desktop, use **Focus mode** to expand the map and its controls. With a keyboard, start typing to focus the answer field or open Explore search.

Choose **New plan** to study a continent or **All continents** over 1–365 days. Meridian distributes still-unseen countries across the introduction days and sets aside up to three final days for review on longer plans. Plans share country progress, and missed introductions carry forward. The target date is for coverage, and retention builds over subsequent reviews.

Use **Defer countries** when creating or editing a plan. The target date applies to the priority countries. Deferred countries become available once all the other countries in the plan reach the retained stage in spaced review.

A one-day plan introduces up to 12 countries per block. After the first recall, it offers another recall about 20 minutes later and a second review about two hours after that when time allows. Start early to leave time for both reviews. The intraday reviews complement the usual next-day review. The block size and intervals are Meridian’s defaults, informed by research showing that the timing of retrieval affects near-term and later recall. [Karpicke and Roediger, 2007](https://pubmed.ncbi.nlm.nih.gov/17576148/)

The six decks contain 193 UN member states plus Palestine and Vatican City. Continent assignments use UN M49 groupings, with Central America and the Caribbean in the North America deck. The maps use Natural Earth’s default boundary data and practice views focus on the main country area. [UN M49](https://unstats.un.org/unsd/methodology/m49/overview/) · [Natural Earth](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/)

## Raw study data

**Study data → Download raw JSON** exports the current progress snapshot, country catalog, and activity history. Progress and plans use `localStorage`. New activity is appended to the `meridian-activity` IndexedDB database in the current browser profile and site origin. The app records answer edits, submitted answers, grades, retries, introductions, map interactions, review scheduling, session activity, and plan changes. Activity starts when you open this version of Meridian.

Each record has a `type`, a Unix `timestampMs`, the `localDate` and `utcOffsetMinutes` at the time of the event, a `pageId`, and a `pageSequence`. Join practice activity on `sessionId` and `promptId`. A `presentationId` distinguishes each time a prompt or its feedback is displayed, including across reloads. The `timing` fields capture elapsed time within that presentation, time while the tab was visible and focused, and time after its map was drawn. An answer event includes the country’s review state before and after grading. Browser storage can be cleared, so keep any exports you want to retain.

## Publish on GitHub Pages

From this directory, create and push a public project repository named `geo` under the same GitHub account as Memos.

```sh
git init -b main
git add .
git commit -m "Add Meridian geography trainer"
gh repo create aarush8/geo --public --source=. --remote=origin --push
```

Open the new repository’s **Settings → Pages**, set **Source** to **GitHub Actions**, then run **Deploy to GitHub Pages** from the **Actions** tab. Later pushes to `main` deploy automatically. The workflow publishes the HTML, JavaScript, CSS, maps, and fonts. [GitHub Pages publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

The existing custom domain on `aarush8.github.io` gives the new project the address `https://aarushassudani.xyz/geo/`. Leave the new repository’s **Custom domain** field blank to inherit that domain. The hosted copy starts with its own browser-saved progress because it uses a different origin from localhost. [Custom domains across project sites](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages#using-a-custom-domain-across-multiple-repositories)

## Learning research

- **Spaced practice.** The scheduler ranks due cards by how overdue they are relative to their last interval and by how often the learner has missed them recently. Successful recall across days lengthens gaps. A miss resets the next review to tomorrow and makes the next few intervals shorter. The starting intervals and difficulty adjustments are app defaults. Spacing experiments show that useful gaps depend on the desired retention period. [Cepeda et al., 2008](https://digitalcommons.usf.edu/psy_facpub/1766/)
- **Map-based retrieval.** The learner types a place’s name from memory after seeing its location. Controlled map-learning experiments found benefits from recall practice. [Carpenter and Pashler, 2007](https://pubmed.ncbi.nlm.nih.gov/17874591/) · [Rohrer et al., 2010](https://pubmed.ncbi.nlm.nih.gov/20053059/)
- **Feedback and relearning.** The app displays the answer and schedules up to two retries per missed place in the session. A successfully recalled place goes back into the spaced schedule. Trials within one day don’t advance the multi-day streak. [Pashler et al., 2005](https://pubmed.ncbi.nlm.nih.gov/15641900/) · [Rawson and Dunlosky, 2011](https://pubmed.ncbi.nlm.nih.gov/21707204/)
- **Reviewing confusions.** The scheduler brings two places together when the learner has confused them and both are due. Research on interleaved visual learning motivated this choice. [Brunmair and Richter, 2019](https://pubmed.ncbi.nlm.nih.gov/31556629/)

Feature shapes use Natural Earth’s 10m Admin 1 and marine area data and 50m lakes. The marine outlines show approximate locations. The Strait of Gibraltar uses the entrance limits catalogued by NOAA. [Admin 1 datasets](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/) · [Physical datasets](https://www.naturalearthdata.com/downloads/10m-physical-vectors/) · [Strait of Gibraltar limits](https://www.ncei.noaa.gov/archive/archive-management-system/OAS/bin/prd/jquery/seaname/details/4)

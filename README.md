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

Drag the practice map to pan. Use the map buttons, mouse wheel, or a two-finger pinch to zoom. With the map focused, use the arrow keys to pan, + and − to zoom, and 0 to reset.

Open **Explore** to use the map outside a practice session. Click or tap a country to show its name for four seconds. Right-click to pin its label, or use **Pin label** after selecting it. Use **Find** to zoom to a country by name and select a pinned name to return to it. Pins stay saved in this browser until you choose **Clear all**.

Choose **New plan** to study a continent or **All continents** over 1–365 days. Meridian distributes still-unseen countries across the introduction days and sets aside up to three final days for review on longer plans. Plans share country progress, and missed introductions carry forward. The target date is for coverage, and retention builds over subsequent reviews.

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

- **Spaced practice.** The app schedules successful recalls at increasing intervals and returns missed countries the next day. The 1, 3, 7, 14, 30, and 60-day intervals are Meridian’s defaults. [Cepeda et al., 2006](https://pubmed.ncbi.nlm.nih.gov/16719566/)
- **Retrieval practice.** The learner types a country name from memory after seeing its location. [Karpicke and Roediger, 2008](https://doi.org/10.1126/science.1152408)
- **Corrective feedback.** The app displays the correct answer and gives missed countries another retrieval attempt. [Pashler et al., 2005](https://pubmed.ncbi.nlm.nih.gov/15641900/)

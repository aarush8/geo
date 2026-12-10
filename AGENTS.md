# Repository Guidelines

## Project Structure

Meridian is a static geography trainer built with HTML, CSS, and browser JavaScript modules. `index.html`, `styles.css`, and `app.js` handle the interface and routing. `study.js` handles grading, spaced reviews, plans, and quizzes. `map.js` renders maps on Canvas, `map-layout.js` handles responsive controls, and `explore.js` manages the Explore view. `activity.js` records study events in IndexedDB. `catalog.js`, `feature-catalog.js`, and `assets/` hold bundled decks, maps, and fonts. Data generators live in `scripts/` and tests live in `test/`.

## Development and Deployment

- `npm start` serves the app at `http://127.0.0.1:4173` using Node.js 18 or later. Use `PORT=4180 npm start` to change the port.
- `npm test` runs all tests with Node’s built-in test runner. `node --test test/quiz.test.js` runs a single suite.
- `python3 scripts/build-maps.py countries.geojson map-subunits.geojson` regenerates the country catalog and map assets from Natural Earth inputs. The `scripts/build-features.py` generator takes state, marine, and lake GeoJSON files, in that order.

The app has no package installation or build step. `.github/workflows/deploy.yml` copies an explicit list of files to GitHub Pages on pushes to `main`. If you add a browser module, add it to that list and use relative paths that work under `/geo/`.

## Coding Style

Use two-space indentation in JavaScript, HTML, and CSS and four spaces in Python. Match nearby JavaScript with single quotes, omitted semicolons, and camelCase names. Use kebab-case for new browser module names and CSS classes. The repository has no configured linter or formatter. Preserve saved study progress when changing browser storage formats.

## Testing

Use `test/<topic>.test.js` with `node:test` and `node:assert/strict`. Use fixed dates for scheduling tests. For UI changes, check desktop and mobile layouts in a browser and verify that affected state survives a reload.

## Commits and Pull Requests

Use short, imperative commit subjects, such as `Add interactive map exploration`. In a pull request, explain the change and how you verified it, link related issues when available, and include screenshots for visible changes.

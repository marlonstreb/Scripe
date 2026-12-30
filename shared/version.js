// The one source of the app version (#.##.##: major . smaller feature . bug fix).
// Update the version for every feature addition (add 1 to the SECOND number, reset the third to 00) and every big fix or minor feature addition, such as new splash or tagline text (add 1 to the THIRD number only).
// The app reads only this file, so editing FEATURES.md never changes the number shown.
// VERSION IS WRITTEN IN SEVERAL PLACES. If you change it, change all of them:
//   1. VERSION below (shared/version.js)
//   2. the "Version" line in FEATURES.md
//   3. "version" in package.json (no leading zeros there: 1.19.01 is written 1.19.1)
//   4. both "version" lines for "scripe" at the top of package-lock.json
export const VERSION = '1.47.00'

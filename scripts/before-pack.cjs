// electron-builder runs this before packaging: an installer must never carry your private extensions.
// The main-process side is left out by "files" in package.json; this guards the screens in dist/.
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function beforePack() {
  if (fs.existsSync(path.join(__dirname, '..', 'dist', 'includes-personal.txt'))) {
    throw new Error('dist/ includes your private extensions. Build the installer with npm run dist:mac or npm run dist:win.');
  }
};

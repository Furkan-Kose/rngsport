// Prerender (scripts/prerender.mjs) için Chrome node_modules içine iner:
// Netlify node_modules'ü önbellekte tuttuğu için her build'de yeniden indirilmez.
const { join } = require("path");

module.exports = {
  cacheDirectory: join(__dirname, "node_modules", ".cache", "puppeteer"),
};

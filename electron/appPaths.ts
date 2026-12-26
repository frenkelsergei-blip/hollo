/**
 * Imported first by main.ts. The app was called Orion before it became Hollo: an existing install
 * keeps its data folder (settings, keys, chats), so nothing is lost or copied.
 */
import { app } from 'electron';
import fs from 'fs';
import path from 'path';

// HOLLO_USER_DATA: a separate data folder (a test profile next to your real one; also HOLLO_HOME for
// ~/.hollo). Two Hollos with different data folders can run side by side.
const own = process.env.HOLLO_USER_DATA?.trim();
if (own) app.setPath('userData', path.resolve(own));
else for (const legacy of ['orion-personal-assistant', 'Orion']) {
  const dir = path.join(app.getPath('appData'), legacy);
  if (fs.existsSync(path.join(dir, 'orion-state.json'))) {
    app.setPath('userData', dir);
    break;
  }
}

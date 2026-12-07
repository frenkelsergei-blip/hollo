/**
 * Imported first by main.ts. The app was called Orion before it became Hollo: an existing install
 * keeps its data folder (settings, keys, chats), so nothing is lost or copied.
 */
import { app } from 'electron';
import fs from 'fs';
import path from 'path';

for (const legacy of ['orion-personal-assistant', 'Orion']) {
  const dir = path.join(app.getPath('appData'), legacy);
  if (fs.existsSync(path.join(dir, 'orion-state.json'))) {
    app.setPath('userData', dir);
    break;
  }
}

// The browser that boards.mjs opens: Chromium, or with ENGINE=webkit the engine
// of Safari, which is what an iPhone's browsers run on.
import * as playwright from 'playwright-core';

const { ENGINE = 'chromium' } = process.env;
if (!['chromium', 'webkit'].includes(ENGINE)) throw new Error(`ENGINE is chromium or webkit, not ${ENGINE}`);

export const launch = () => playwright[ENGINE].launch(ENGINE === 'chromium' ? { channel: 'chromium' } : {}).catch((e) => {
  throw new Error(`${e.message.split('\n')[0]}\nInstall the browser with: npx playwright-core install ${ENGINE}`);
});

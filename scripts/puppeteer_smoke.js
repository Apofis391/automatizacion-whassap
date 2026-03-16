const puppeteer = require('puppeteer');

async function main() {
  const executablePath = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || puppeteer.executablePath();
  console.log('Using executablePath:', executablePath);

  const browser = await puppeteer.launch({
    headless: false,
    executablePath,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu'
    ]
  });

  const page = await browser.newPage();
  await page.goto('https://example.com', { waitUntil: 'domcontentloaded', timeout: 30000 });
  const title = await page.title();
  console.log('Page title:', title);

  await browser.close();
  console.log('OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

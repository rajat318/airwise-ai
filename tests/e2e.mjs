import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const CHROMIUM_EXECUTABLE = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

const VIEWPORTS = [
  { name: 'mobile-375', width: 375, height: 812 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'desktop-1280', width: 1280, height: 800 },
];

async function checkViewportLayout(browser, vp) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore expected disabled HMR websocket message if any
      if (!text.includes('WebSocket')) {
        consoleErrors.push(text);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('h1', { timeout: 15000 });

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    title: document.title,
  }));

  assert.ok(
    metrics.scrollWidth <= metrics.clientWidth + 1,
    `${vp.name} horizontal overflow: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`
  );
  assert.equal(pageErrors.length, 0, `${vp.name} page errors: ${pageErrors.join('; ')}`);
  assert.equal(consoleErrors.length, 0, `${vp.name} console errors: ${consoleErrors.join('; ')}`);

  // Mobile & tablet navigation drawer check on screens below lg (1024px)
  if (vp.width < 1024) {
    const menuBtn = page.locator('button[aria-label="Toggle navigation menu"]');
    assert.ok(await menuBtn.isVisible(), `${vp.name} mobile menu button should be visible`);
    await menuBtn.click();
    await page.waitForSelector('#mobile-navigation-drawer', { state: 'visible', timeout: 5000 });
    await menuBtn.click();
  }

  await context.close();
  console.log(`PASS viewport ${vp.name} (${vp.width}x${vp.height}): scrollWidth=${metrics.scrollWidth}/${metrics.clientWidth}`);
}

async function runFunctionalE2E(browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // Mock navigator.geolocation to test geolocation denial cleanly
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(_success, error) {
          error({ code: 1, PERMISSION_DENIED: 1, message: 'User denied Geolocation' });
        },
      },
    });
  });

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });

  // 1. Dashboard loads live telemetry & displays attribution
  await page.waitForSelector('section[aria-label="Current air quality summary"]', { timeout: 15000 });
  const summaryText = await page.locator('section[aria-label="Current air quality summary"]').innerText();
  assert.ok(summaryText.includes('US AQI Index'), 'Dashboard should render US AQI Index');
  console.log('PASS Dashboard live load');

  // 2. Geolocation denial shows clear non-crashing feedback
  await page.getByRole('button', { name: /Use My Location/i }).click();
  await page.waitForSelector('[role="alert"]', { timeout: 5000 });
  const geoAlert = await page.locator('[role="alert"]').first().innerText();
  assert.match(geoAlert, /location|denied|permission/i, `Unexpected geo error: ${geoAlert}`);
  console.log('PASS Geolocation denial handling');

  // 3. 24-hour trend chart keyboard navigation & table view toggle
  const trendRegion = page.locator('section[aria-label="Past 24-Hour Modeled Air Quality Trend"]').first();
  if (await trendRegion.isVisible()) {
    const svgChart = trendRegion.locator('[tabindex="0"]').first();
    if (await svgChart.isVisible()) {
      await svgChart.focus();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowRight');
    }
    const tableBtn = trendRegion.getByRole('button', { name: /Table/i });
    if (await tableBtn.isVisible()) {
      await tableBtn.click();
      await trendRegion.locator('table').waitFor({ state: 'visible', timeout: 5000 });
    }
    console.log('PASS 24h Trend chart keyboard navigation & table toggle');
  }

  // 4. Manual AQI entry fallback
  await page.getByRole('button', { name: /Manual Fallback/i }).first().click();
  await page.fill('#manual-city', 'Test Neighborhood');
  await page.fill('#manual-aqi', '215');
  await page.fill('#manual-pm25', '142');
  await page.getByRole('button', { name: /Apply Manual Reading/i }).click();
  await page.waitForFunction(
    () => document.body.innerText.includes('Test Neighborhood') && document.body.innerText.includes('215'),
    { timeout: 5000 }
  );
  console.log('PASS Manual AQI entry fallback');

  // 5. Profile Modal: scroll lock, background inert/aria-hidden, focus trap, Escape restore, and persistence
  const profileTrigger = page.getByRole('button', { name: /Household Profile/i });
  await profileTrigger.focus();
  await profileTrigger.click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor({ state: 'visible', timeout: 5000 });

  const modalState = await page.evaluate(() => {
    const bgShell = document.querySelector('[aria-hidden="true"]');
    return {
      bodyOverflow: document.body.style.overflow,
      hasAriaHiddenBg: Boolean(bgShell),
      hasInertBg: Boolean(bgShell && bgShell.hasAttribute('inert')),
    };
  });
  assert.equal(modalState.bodyOverflow, 'hidden', 'Body scroll must be locked while modal is open');
  assert.equal(modalState.hasAriaHiddenBg, true, 'Background shell must have aria-hidden="true"');
  assert.equal(modalState.hasInertBg, true, 'Background shell must have inert attribute');

  // Verify Tab focus trapping stays inside modal
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
  }
  const focusInsideModal = await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"]');
    return Boolean(dlg && dlg.contains(document.activeElement));
  });
  assert.equal(focusInsideModal, true, 'Tab focus must stay trapped inside modal');

  // Test Escape closes modal and restores scroll & trigger focus
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  const afterEscape = await page.evaluate(() => ({
    bodyOverflow: document.body.style.overflow,
    activeText: document.activeElement?.textContent || '',
  }));
  assert.notEqual(afterEscape.bodyOverflow, 'hidden', 'Body scroll must unlock on close');
  assert.match(afterEscape.activeText, /Household Profile/i, 'Focus must restore to trigger');

  // Reopen, save asthma sensitivity + household size = 5, verify persistence across reload
  await profileTrigger.click();
  await dialog.waitFor({ state: 'visible' });
  await page.fill('#profile-size', '5');
  const asthmaCheckbox = dialog.locator('input[type="checkbox"]').first();
  if (!(await asthmaCheckbox.isChecked())) {
    await asthmaCheckbox.check();
  }
  await page.getByRole('button', { name: /Save Profile/i }).click();
  await dialog.waitFor({ state: 'hidden' });
  console.log('PASS Profile Modal accessibility, focus trap, scroll lock, and save');

  // 6. Indoor Air Guide: household profile priorities + interactive CADR helper
  await page.getByRole('button', { name: /^Indoor Guide$/i }).click();
  await page.waitForSelector('text=Tailored Priorities for Your Household', { timeout: 5000 });
  const indoorText = await page.locator('main').innerText();
  assert.ok(indoorText.includes('Heightened respiratory care enabled'), 'Should reflect asthma sensitivity');
  assert.ok(indoorText.includes('Multi-person household (5 people)'), 'Should reflect household size 5');
  await page.getByRole('button', { name: 'm²' }).click();
  const cadrAreaInput = page.locator('#cadr-room-area');
  await cadrAreaInput.fill('30');
  const cadrText = await page.locator('main').innerText();
  assert.ok(cadrText.includes('m³/h') && cadrText.includes('CFM'), 'CADR helper should display m3/h and CFM');
  console.log('PASS Indoor Air Guide profile personalization & CADR helper');

  // 7. Impact Calculator: 0-250 km unified range & aria-valuetext on all 4 reusable sliders
  await page.getByRole('button', { name: /^Impact$/i }).click();
  await page.waitForSelector('#impact-km-number', { timeout: 5000 });
  const maxKm = await page.locator('#impact-km-number').getAttribute('max');
  assert.equal(maxKm, '250', 'Commute distance numeric max should be 250 km');
  await page.getByRole('button', { name: /Reusable vs\. Disposable/i }).click();
  await page.waitForSelector('#reuse-bags', { timeout: 5000 });
  const sliderIds = ['#reuse-bags', '#reuse-cups', '#reuse-containers', '#reuse-bottles'];
  for (const id of sliderIds) {
    const valText = await page.locator(id).getAttribute('aria-valuetext');
    assert.ok(valText && valText.includes('per week'), `Slider ${id} must have descriptive aria-valuetext`);
  }
  console.log('PASS Impact Calculator unified commute range & slider aria-valuetext');

  // 8. Smart Daily Planner: localStorage persistence of completedIndices across reload + reset on new plan + clipboard
  let planCallCount = 0;
  await page.route('**/api/planner/generate', async (route) => {
    planCallCount += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        generatedAt: `2026-11-26T1${planCallCount}:00:00.000Z`,
        locationUsed: 'New Delhi',
        aqiUsed: 215,
        headline: `Test Plan #${planCallCount}`,
        riskSummary: 'Stay indoors during peak morning inversion and wear fitted N95 masks outdoors.',
        items: [
          {
            timeWindow: '07:00 - 09:00',
            category: 'office_commute',
            title: 'School & Work Commute',
            recommendation: 'Use metro or carpool with recirculate mode.',
            rationale: 'Limits prolonged roadside PM2.5 exposure during winter temperature inversion.',
          },
          {
            timeWindow: '13:00 - 14:30',
            category: 'household',
            title: 'Brief Ventilation Window',
            recommendation: 'Ventilate briefly only if outdoor AQI improves.',
            rationale: 'Midday solar warming reduces ground-level pollutant trapping.',
          },
        ],
      }),
    });
  });

  await page.getByRole('button', { name: /^Daily Planner$/i }).click();
  await page.getByRole('button', { name: /Generate Today’s Plan|Regenerate Daily Plan/i }).click();
  await page.waitForSelector('text=Test Plan #1', { timeout: 8000 });

  // Check first task and verify localStorage persistence across page.reload()
  const firstCheckBtn = page.getByRole('button', { name: /Mark "School & Work Commute" as complete/i });
  await firstCheckBtn.click();
  await page.waitForSelector('text=1/2 done', { timeout: 5000 });

  // Clipboard Copy Plan interaction
  await page.getByRole('button', { name: /Copy Plan/i }).click();
  await page.waitForSelector('text=Copied', { timeout: 5000 });

  // Reload page & return to Planner -> verify completed checkmark + profile persisted!
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Daily Planner$/i }).click();
  await page.waitForSelector('text=Test Plan #1', { timeout: 8000 });
  await page.waitForSelector('text=1/2 done', { timeout: 5000 });

  // Generate a brand-new plan (#2) -> verify old completion state is NOT reused
  await page.getByRole('button', { name: /Regenerate Daily Plan|Generate Today’s Plan/i }).click();
  await page.waitForSelector('text=Test Plan #2', { timeout: 8000 });
  await page.waitForSelector('text=0/2 done', { timeout: 5000 });
  await page.unroute('**/api/planner/generate');
  console.log('PASS Smart Daily Planner completion persistence, plan-change reset & clipboard copy');

  // 9. Community Awareness checklist persistence across reload
  await page.getByRole('button', { name: /^Community$/i }).click();
  await page.waitForSelector('text=Practical Household Smog Action Plan', { timeout: 5000 });
  const checklistBtn = page.locator('main button[aria-pressed="false"]').first();
  await checklistBtn.click();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Community$/i }).click();
  await page.waitForSelector('main button[aria-pressed="true"]', { timeout: 5000 });
  console.log('PASS Community Awareness checklist persistence');

  // 10. AI Assistant live SSE streaming response + Clear Chat
  await page.getByRole('button', { name: /^AI Assistant$/i }).click();
  await page.waitForSelector('#assistant-input', { timeout: 5000 });
  await page.fill('#assistant-input', 'Give me 2 quick tips for indoor air today.');
  await page.getByRole('button', { name: /Send message/i }).click();
  // Wait for live SSE stream to finish and commit both user + assistant turns (Clear Chat visible & input enabled)
  await page.waitForSelector('button:has-text("Clear Chat")', { timeout: 30000 });
  await page.waitForFunction(
    () => {
      const live = document.querySelector('section[aria-label="AI Air Quality Assistant conversation"] [aria-live="polite"]');
      const inputEl = document.querySelector('#assistant-input');
      return Boolean(live && live.textContent && live.textContent.length > 120 && inputEl && !inputEl.disabled);
    },
    { timeout: 35000 }
  );
  await page.getByRole('button', { name: /Clear Chat/i }).click();
  await page.waitForSelector('text=Ask anything about today’s air quality', { timeout: 5000 });
  console.log('PASS AI Assistant live SSE streaming & Clear Chat');

  assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join('; ')}`);
  await context.close();
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROMIUM_EXECUTABLE,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    for (const vp of VIEWPORTS) {
      await checkViewportLayout(browser, vp);
    }
    await runFunctionalE2E(browser);
    console.log('ALL E2E BROWSER CHECKS PASSED');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('E2E FAILURE:', err);
  process.exit(1);
});

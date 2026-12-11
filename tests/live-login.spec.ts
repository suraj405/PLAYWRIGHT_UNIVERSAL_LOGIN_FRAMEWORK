
import { test, expect, type Page, type Locator } from '@playwright/test';

// ======================================================
// 1. CONFIGURATION
// ======================================================

const TARGET_URL =
  process.env.TARGET_URL ||
  'https://hrms.quantumqlabs.com/login';

const AUTHORIZED =
  process.env.AUTHORIZED_TO_TEST === 'true';

// Hybrid credentials:
// Site-specific credentials take priority.
// Shared credentials are used as fallback.

const USERNAME =
  process.env.SITE_TEST_USERNAME ||
  process.env.TEST_USERNAME;

const PASSWORD =
  process.env.SITE_TEST_PASSWORD ||
  process.env.TEST_PASSWORD;

// Optional selector that identifies a successfully
// authenticated page, e.g. [data-testid="dashboard"].

const SUCCESS_SELECTOR =
  process.env.AUTH_SUCCESS_SELECTOR;

type LocatorScope = Page | Locator;

// ======================================================
// 2. URL VALIDATION
// ======================================================

function validateTargetUrl(): URL {
  if (!AUTHORIZED) {
    throw new Error(
      'Authorization not confirmed. Set AUTHORIZED_TO_TEST=true ' +
      'only if you have permission to test this website.'
    );
  }

  let url: URL;

  try {
    url = new URL(TARGET_URL);
  } catch {
    throw new Error('Invalid website URL.');
  }

  if (url.protocol !== 'https:') {
    throw new Error(
      'This live-site test requires an HTTPS URL.'
    );
  }

  return url;
}

// ======================================================
// 3. UNIVERSAL LOCATOR DETECTOR
// ======================================================

async function findUniqueVisible(
  scope: LocatorScope,
  selectors: string[]
): Promise<Locator | null> {

  for (const selector of selectors) {

    const elements = scope.locator(selector);

    const count = await elements.count();

    const visibleElements: Locator[] = [];

    for (let i = 0; i < count; i++) {

      const element = elements.nth(i);

      const visible = await element
        .isVisible()
        .catch(() => false);

      const enabled = await element
        .isEnabled()
        .catch(() => false);

      if (visible && enabled) {
        visibleElements.push(element);
      }
    }

    if (visibleElements.length > 1) {
      throw new Error(
        `Ambiguous locator: ${selector}. ` +
        `${visibleElements.length} visible matches found.`
      );
    }

    if (visibleElements.length === 1) {
      return visibleElements[0];
    }
  }

  return null;
}

// ======================================================
// 4. LOGIN FORM DETECTION
// ======================================================

async function detectLoginForm(page: Page) {

  console.log('Detecting login form...');

  const password = await findUniqueVisible(page, [
    'input[type="password"]'
  ]);

  if (!password) {
    throw new Error(
      'Password field not detected. ' +
      'Login page may require manual configuration.'
    );
  }

  // Prefer searching inside the form containing
  // the detected password field.

  const form = password.locator(
    'xpath=ancestor::form[1]'
  );

  const formCount = await form.count();

  const scope: LocatorScope =
    formCount > 0 ? form : page;

  // Username / email detection

  const username = await findUniqueVisible(scope, [
    'input[type="email"]',
    'input[autocomplete="username"]',
    'input[name*="email" i]',
    'input[id*="email" i]',
    'input[name*="user" i]',
    'input[id*="user" i]',
    'input[type="text"]'
  ]);

  if (!username) {
    throw new Error(
      'Username/email field not detected.'
    );
  }

  // Submit button detection

  const submit = await findUniqueVisible(scope, [
    'button[type="submit"]',
    'input[type="submit"]',
    'button:has-text("Login")',
    'button:has-text("Log in")',
    'button:has-text("Sign in")',
    'button:has-text("Sign In")'
  ]);

  if (!submit) {
    throw new Error(
      'Login submit button not detected.'
    );
  }

  console.log('Login form detected successfully.');

  return {
    username,
    password,
    submit
  };
}

// ======================================================
// 5. LOGIN ERROR DETECTION
// ======================================================

async function detectLoginError(page: Page) {

  const errorSelectors = [
    '[role="alert"]',
    '[aria-live="assertive"]',
    '.error-message',
    '.alert-danger',
    '[class*="error-message" i]'
  ];

  for (const selector of errorSelectors) {

    const element = page.locator(selector).first();

    if (await element.isVisible().catch(() => false)) {

      const message = await element
        .innerText()
        .catch(() => '');

      if (message.trim()) {
        return message.trim();
      }
    }
  }

  return null;
}

// ======================================================
// 6. LOGIN TEST
// ======================================================

test('Universal live website login test', async ({
  page
}, testInfo) => {

  test.setTimeout(60000);

  const url = validateTargetUrl();

  console.log('\n================================');
  console.log('UNIVERSAL LOGIN TEST');
  console.log('================================');

  console.log('Target:', url.origin);

  // Open website

  await page.goto(TARGET_URL, {
    waitUntil: 'domcontentloaded',
    timeout: 45000
  });

  console.log('Website opened.');

  // Detect login form

  const form = await detectLoginForm(page);

  console.log('Username locator detected.');
  console.log('Password locator detected.');
  console.log('Submit button detected.');

  // If credentials are unavailable, test only
  // login-page discovery. Do not invent credentials.

  if (!USERNAME || !PASSWORD) {

    console.log(
      'NEEDS_CONFIGURATION: No authorized test credentials supplied.'
    );

    testInfo.annotations.push({
      type: 'authentication',
      description:
        'Login form detected. Authentication not attempted because credentials are missing.'
    });

    await expect(form.password).toBeVisible();

    return;
  }

  // Enter authorized test credentials

  console.log('Entering authorized test credentials.');

  await form.username.fill(USERNAME);

  await form.password.fill(PASSWORD);

  // Submit login form

  const originalUrl = page.url();

  console.log('Submitting login form.');

  await form.submit.click();

  await page.waitForTimeout(2000);

  // Check authentication error

  const error = await detectLoginError(page);

  if (error) {

    console.log('LOGIN REJECTED:', error);

    testInfo.annotations.push({
      type: 'authentication',
      description: 'Login rejected: ' + error
    });

    return;
  }

  // Check for MFA or OTP requirement

  const mfaField = page.locator(
    'input[autocomplete="one-time-code"], ' +
    'input[name*="otp" i], ' +
    'input[name*="totp" i]'
  ).first();

  if (await mfaField.isVisible().catch(() => false)) {

    console.log(
      'NEEDS_CONFIGURATION: MFA/OTP verification detected.'
    );

    testInfo.annotations.push({
      type: 'authentication',
      description: 'MFA verification required. No bypass attempted.'
    });

    return;
  }

  // Verify login only with an application-specific
  // authenticated-state selector.

  if (SUCCESS_SELECTOR) {

    const successElement = page.locator(
      SUCCESS_SELECTOR
    ).first();

    await expect(successElement).toBeVisible({
      timeout: 10000
    });

    console.log('LOGIN SUCCESSFULLY VERIFIED.');

    testInfo.annotations.push({
      type: 'authentication',
      description: 'Authenticated state verified using configured selector.'
    });

  } else {

    console.log('LOGIN SUBMITTED.');

    console.log(
      'RESULT UNVERIFIED: Configure AUTH_SUCCESS_SELECTOR ' +
      'to confirm the authenticated state.'
    );

    console.log('Previous URL:', originalUrl);
    console.log('Current URL:', page.url());

    testInfo.annotations.push({
      type: 'authentication',
      description:
        'Credentials submitted, but successful authentication was not independently verified.'
    });
  }

  // Save screenshot as a test artifact

  const screenshotPath = testInfo.outputPath(
    'live-login-result.png'
  );

  await page.screenshot({
    path: screenshotPath,
    fullPage: true
  });

  await testInfo.attach('Login result screenshot', {
    path: screenshotPath,
    contentType: 'image/png'
  });

  console.log('Screenshot captured.');
});
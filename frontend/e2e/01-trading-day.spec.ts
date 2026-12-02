import fs from "node:fs";

import { expect, test, type Page } from "@playwright/test";

/**
 * One trading day, start to finish, through the real screens:
 * Owner sets the shop up and goes live -> Cashier sells -> Owner receives stock, refunds and records an expense ->
 * Cashier closes -> Owner reviews the closing, reads reports, checks audit, settings and the Excel preview.
 * The tests run in order and share the same throwaway database.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { username: process.env.E2E_OWNER ?? "e2e_owner", password: process.env.E2E_OWNER_PASSWORD ?? "" };
const CASHIER = { username: "asha", first: "Start-Day-2026", own: "Shop-Till-7781" };
const WORKBOOK = process.env.MERIBA_WORKBOOK ?? "";
const today = new Date().toISOString().slice(0, 10);

async function signIn(page: Page, username: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "LOGIN" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}

/** Go to a screen from the menu and wait until that screen is actually showing.
 *  Without the wait, a check can run against the screen being left, which is still on display for a moment. */
async function openScreen(page: Page, link: string, heading: string | RegExp) {
  await menuLink(page, link).then((l) => l.click());
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
}

/** A sidebar link, after opening its group if that group is closed. (Help is outside the groups, always showing.) */
async function menuLink(page: Page, name: string) {
  const menu = page.getByRole("navigation", { name: "Main menu" });
  const link = menu.getByRole("link", { name, exact: true });
  const closed = menu.getByRole("button", { expanded: false });
  while (!(await link.isVisible()) && (await closed.count()) > 0) await closed.first().click();
  return link;
}

/** Answer Yes in the app's confirmation box, after checking what it asks. */
async function confirmYes(page: Page, yes: string, asks?: string | RegExp) {
  const box = page.getByRole("alertdialog");
  if (asks) await expect(box).toContainText(asks);
  await box.getByRole("button", { name: yes }).click();
  await expect(box).toBeHidden();
}

/** Add a quantity typed on the sheet to the current sale. */
async function addToSale(page: Page, product: string, quantity: string) {
  await page.getByLabel(new RegExp(`Quantity of ${product}.* sold`)).fill(quantity);
  await page.getByRole("button", { name: new RegExp(`Add ${product}.* to the sale`) }).click();
}

function acceptDialogs(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
}

test("sign-in refuses a wrong password in plain words", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/); // not signed in: sent to the sign-in page
  await page.getByLabel("Username").fill(OWNER.username);
  await page.getByLabel("Password", { exact: true }).fill("definitely-wrong");
  await page.getByRole("button", { name: "LOGIN" }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("The username or password is not correct");
});

test("owner sets up the shop and goes live", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, OWNER.username, OWNER.password);
  await expect(page.getByText("The shop is not ready for selling yet")).toBeVisible();

  // Products
  await (await menuLink(page, "Products")).click();
  for (const p of [
    { name: "Konyagi ndogo", volume: "200", unit: "Bottle", bottles: "", price: "4500", cost: "3750" },
    { name: "Safari Kubwa", volume: "500", unit: "Crate", bottles: "25", price: "36000", cost: "34000" },
  ]) {
    await page.getByRole("button", { name: "+ Add Product" }).click();
    const form = page.getByRole("dialog");
    // typed key by key, as a person would: the cursor must stay in the box while the window re-draws
    await form.getByLabel("Product Name").click();
    await page.keyboard.type(p.name, { delay: 15 });
    await expect(form.getByLabel("Product Name")).toHaveValue(p.name);
    // Unit is a fixed list, not free text
    await expect(form.getByLabel("Unit", { exact: true }).locator("option")).toHaveText(["Bottle", "Crate", "Carton", "Box", "Pack"]);
    await form.getByLabel("Unit", { exact: true }).selectOption(p.unit);
    await form.getByLabel("Volume (ml)").fill(p.volume);
    if (p.bottles) await form.getByLabel("Bottles in one crate").fill(p.bottles);
    await form.getByLabel("Selling Price (TZS)").fill(p.price);
    await form.getByLabel("Purchase Price (TZS)").fill(p.cost);
    await form.getByRole("button", { name: "Save Product" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("cell", { name: p.name, exact: true })).toBeVisible();
  }
  // the table shows the agreed columns, in the agreed order
  await expect(page.getByRole("columnheader")).toHaveText([
    /^S.No( [▲▼])?$/, /^Product$/, /^Unit/, /^Volume \(ml\)/, /^Closing Stock/, /^Purchase Price/, /^Selling Price/,
    /^Total Sales/, /^Profit/, /^Stock/, /^Actions/]);
  const safariRow = page.getByRole("row").filter({ hasText: "Safari Kubwa" });
  await expect(safariRow).toContainText("Crate");
  await expect(safariRow).toContainText("25 bottles");
  await expect(safariRow).toContainText("500 ml");
  await expect(safariRow).toContainText("34,000"); // the purchase price entered, as on the Excel sheet
  // a product cannot be put on sale without a price
  await page.getByRole("button", { name: "+ Add Product" }).click();
  await page.getByRole("dialog").getByLabel("Product Name").fill("mkwawa");
  await page.getByRole("button", { name: "Save Product" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("cannot be on sale without one");
  await page.getByRole("button", { name: "Cancel" }).click();

  // Cashier account
  await (await menuLink(page, "Users")).click();
  await page.getByRole("button", { name: "+ Add User" }).click();
  await page.getByLabel("Username").fill(CASHIER.username);
  await page.getByLabel("Full name").fill("Asha Juma");
  await page.getByRole("radio", { name: /^Cashier/ }).check();
  await page.getByLabel("First password").fill(CASHIER.first);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Asha Juma", exact: true })).toBeVisible();

  // Physical count sheet, then the Owner's approval
  await (await menuLink(page, "Stock")).click();
  await expect(page.getByRole("heading", { name: "Opening Stock Count" })).toBeVisible();
  await page.getByLabel("Counted by").fill("Juma");
  await page.getByLabel("Quantity counted for Konyagi ndogo 200ml").fill("48");
  await page.getByLabel("Quantity counted for Safari Kubwa").fill("10");
  await page.getByRole("button", { name: /Save 2 to the count sheet/ }).click();
  await expect(page.getByText("Stock does not change until the Owner approves")).toBeVisible();
  await page.getByRole("button", { name: "Approve the count" }).click();
  // the question is asked in a toast on the page, not in the browser's own pop-up
  const approval = page.getByRole("alertdialog");
  await expect(approval).toContainText(/Approve this physical count of \d+ product\(s\)\? The counted quantities become live stock\./);
  await approval.getByRole("button", { name: "Yes, approve" }).click();
  await expect(page.getByText("Count sheet approved")).toBeVisible();
  await expect(page.getByText("Opening stock is approved for every product on sale")).toBeVisible();

  // Go live: zero needs its own confirmation
  await (await menuLink(page, "Setup")).click();
  await expect(page.getByRole("heading", { name: "First-time Setup" })).toBeVisible();
  const goLive = page.getByRole("button", { name: "Approve and start live selling" });
  await page.getByLabel("Verified balance (TZS)").fill("0");
  await page.getByLabel("Correct as of (cutover date)").fill(today);
  await page.getByLabel(/I approve the products/).check();
  await expect(goLive).toBeDisabled(); // TZS 0 not yet confirmed as a new baseline
  await page.getByLabel(/genuinely new starting point/).check();
  await expect(goLive).toBeEnabled();
  await goLive.click();
  await expect(page.getByText(/The shop went live/)).toBeVisible();
});

test("cashier chooses a password, starts the day and sells", async ({ page }) => {
  await signIn(page, CASHIER.username, CASHIER.first);
  await expect(page).toHaveURL(/\/change-password$/); // a password set by someone else must be changed first
  await page.getByLabel("Current password").fill(CASHIER.first);
  await page.getByLabel("New password", { exact: true }).fill(CASHIER.own);
  await page.getByLabel("New password again").fill(CASHIER.own);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("heading", { name: /Hello, Asha Juma/ })).toBeVisible();

  // the cashier sees only daily selling
  const menu = page.getByRole("navigation", { name: "Main menu" });
  await expect(menu.getByRole("link")).toHaveText(["Home", "Today's Sales", "Daily Sheet", "Close Day", "My Payments", "Help"]);
  await expect(page.getByRole("banner").getByRole("link", { name: "Help" })).toHaveCount(0); // Help is in the sidebar, not the top bar
  await expect(menu.getByRole("button")).toHaveText(["Selling"]); // the sidebar's only group for a cashier, open on Home
  await page.goto("/users");
  await expect(page.getByText("This page is not available for your account")).toBeVisible();
  await page.goto("/");

  // on a phone the sidebar is hidden behind the Menu button, and closes once a page is chosen
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: /Menu/ }).click();
  await menu.getByRole("link", { name: "Today's Sales" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Today's Sales" })).toBeVisible();
  await expect(menu).toBeHidden();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");

  await page.getByRole("link", { name: "Start Day" }).click();
  await expect(page.getByText("Opening cumulative sales balance")).toBeVisible();
  await page.getByLabel("Cash float in the drawer (TZS)").fill("100000");
  await page.getByRole("button", { name: /Start Day with TZS 100,000 float/ }).click();
  await confirmYes(page, "Yes, start the day", "Start the day with TZS 100,000 in the drawer?");
  await expect(page).toHaveURL(/\/sheet$/);

  // Sales are typed on the Daily Sheet, the only place they are entered
  await expect(page.getByRole("heading", { level: 1, name: "Daily Sheet" })).toBeVisible();
  const konyagi = page.getByRole("row").filter({ hasText: "Konyagi ndogo 200ml" });
  const entry = page.getByRole("dialog", { name: "Save this sale" });
  const saved = page.getByRole("dialog", { name: "Sale saved" });

  // Sale 1: two bottles, cash with change
  const cart = page.getByRole("region", { name: "Current sale" });
  const takePayment = cart.getByRole("button", { name: /^Take payment/ });
  await addToSale(page, "Konyagi ndogo", "2");
  await page.reload(); // the sale being put together is not lost
  await expect(cart.getByTestId("cart-total")).toHaveText("TZS 9,000");
  await takePayment.click();
  await expect(entry.getByTestId("sale-total")).toHaveText("TZS 9,000");
  await entry.getByLabel("Cash received (TZS)").fill("10000");
  await expect(entry.getByText("Change to give back")).toBeVisible();
  await entry.getByRole("button", { name: /^Save sale/ }).click();
  await expect(saved).toContainText(/MB-\d{8}-0001/);
  await expect(saved).toContainText("Give change: TZS 1,000");
  await expect(saved.getByRole("button", { name: "Print Receipt" })).toBeVisible();
  await saved.getByRole("button", { name: "Back to the sheet" }).click();
  // the sheet has worked out the rest: Sales 2, Closing stock 48 - 2
  await expect(konyagi.getByRole("cell").nth(4)).toHaveText("2");
  await expect(konyagi.getByRole("cell").nth(5)).toHaveText(/^46\b/);

  // Sale 2: one crate, part cash and part mobile money
  await page.getByLabel("Find a product on the sheet").fill("safari");
  await expect(konyagi).toHaveCount(0);
  await addToSale(page, "Safari Kubwa", "1");
  await takePayment.click();
  await entry.getByRole("button", { name: "Customer is paying with more than one method" }).click();
  await entry.getByLabel("Cash received (TZS)").fill("6000");
  await expect(entry.getByText(/Still to pay: TZS 30,000/)).toBeVisible();
  await expect(entry.getByRole("button", { name: /^Save sale/ })).toBeDisabled();
  // The second payment: Mobile Money, then which provider (required)
  await entry.getByRole("radiogroup", { name: "Payment 2 method" }).getByRole("radio", { name: /Mobile Money/ }).click();
  await entry.getByRole("radio", { name: "M-PESA" }).click();
  await entry.getByLabel("Mobile Money · M-PESA amount (TZS)").fill("30000");
  await entry.getByRole("button", { name: /^Save sale/ }).click();
  await expect(saved).toContainText(/MB-\d{8}-0002/);
  await saved.getByRole("button", { name: "Back to the sheet" }).click();
  await page.getByLabel("Find a product on the sheet").fill("");

  // Sale 3: two products in one transaction, exact cash (the Owner will cancel this one later)
  await addToSale(page, "Konyagi ndogo", "2");
  await addToSale(page, "Safari Kubwa", "2");
  await expect(cart.getByTestId("cart-total")).toHaveText("TZS 81,000");
  await cart.getByRole("button", { name: /One less Konyagi/ }).click();
  await cart.getByLabel(/Quantity of Safari Kubwa.* in this sale/).fill("1");
  await expect(cart.getByTestId("cart-total")).toHaveText("TZS 40,500");
  // an item added by mistake is taken out again
  await cart.getByRole("button", { name: /Remove Safari Kubwa/ }).click();
  await expect(cart.getByTestId("cart-total")).toHaveText("TZS 4,500");
  await addToSale(page, "Safari Kubwa", "1");
  await page.setViewportSize({ width: 390, height: 800 }); // on a phone every control of the sale stays on screen
  await cart.scrollIntoViewIfNeeded();
  await cart.getByRole("button", { name: "Show items" }).click();
  await expect(cart.getByRole("button", { name: /Remove Safari Kubwa/ })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1366, height: 768 });
  await takePayment.click();
  await expect(entry.getByTestId("sale-total")).toHaveText("TZS 40,500");
  await entry.getByRole("button", { name: /^Save sale/ }).click();
  await expect(saved).toContainText(/MB-\d{8}-0003/);
  await expect(saved).toContainText("Konyagi ndogo 200ml");
  await expect(saved).toContainText("Safari Kubwa");
  await expect(cart).toHaveCount(0);
  await saved.getByRole("button", { name: "Back to the sheet" }).click();
  await expect(konyagi.getByRole("cell").nth(4)).toHaveText("3");

  await openScreen(page, "Today's Sales", "Today's Sales");
  await expect(page.getByRole("row").filter({ hasText: /MB-\d{8}-000/ })).toHaveCount(3);
  // a cashier can look at a receipt but cannot cancel or refund
  await page.getByRole("row").filter({ hasText: /-0003/ }).getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Print", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Cancel sale…|Refund)$/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("owner receives stock, refunds an item and records an expense during the day", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, OWNER.username, OWNER.password);

  await (await menuLink(page, "Receive Stock")).click();
  await page.getByLabel("Add a product that was delivered").fill("kony");
  await page.getByRole("button", { name: /Konyagi ndogo 200ml/ }).click();
  await page.getByLabel("Quantity received of Konyagi ndogo").fill("24");
  await page.getByRole("button", { name: /Save delivery of 1 product/ }).click();
  await page.getByRole("button", { name: "Yes, add to stock" }).click();
  await expect(page.getByText(/Delivery saved/)).toBeVisible();

  // The Owner opens a till of their own, so two drawers are open at once
  await openScreen(page, "Home", /Hello, Test Owner/);
  await page.getByRole("link", { name: "Start Day" }).click();
  await page.getByRole("button", { name: /Start Day with TZS 0 float/ }).click();
  await confirmYes(page, "Yes, start the day");
  await expect(page).toHaveURL(/\/sheet$/);

  // Refund one bottle in cash: with two drawers open, the screen must ask which one
  await openScreen(page, "Today's Sales", "Sales");
  await page.getByRole("row").filter({ hasText: /-0001/ }).getByRole("button", { name: "View" }).click();
  await page.getByRole("button", { name: "Refund", exact: true }).click();
  await page.getByLabel("Quantity of Konyagi ndogo 200ml to refund").fill("1");
  await page.getByRole("radio", { name: "Cash" }).click();
  await page.getByLabel("Reason for the refund").fill("Bottle was leaking");
  await page.getByRole("button", { name: /Refund TZS 4,500/ }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Choose which cashier's drawer");
  await page.getByLabel("Which drawer is the cash taken from?").selectOption({ label: "Asha Juma's drawer" });
  await page.getByRole("button", { name: /Refund TZS 4,500/ }).click();
  await confirmYes(page, "Yes, refund", "Give back TZS 4,500 by Cash?");
  await expect(page.getByRole("dialog").getByText(/Refund of TZS 4,500 by Cash/)).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  // Cancel (void) the third sale, with a reason
  await page.getByRole("row").filter({ hasText: /-0003/ }).getByRole("button", { name: "View" }).click();
  await page.getByRole("button", { name: "Cancel sale…" }).click();
  await page.getByRole("button", { name: "Cancel this sale", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert").filter({ hasText: "reason" })).toBeVisible(); // not without a reason
  await page.getByLabel("Reason for cancelling").click();
  await page.keyboard.type("Rung up by mistake", { delay: 5 });
  await page.getByRole("button", { name: "Cancel this sale", exact: true }).click();
  await confirmYes(page, "Yes, cancel this sale", /Cancel sale .*-0003/);
  await expect(page.getByRole("dialog").getByText(/Cancelled by Test Owner\. Reason: Rung up by mistake/)).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("row").filter({ hasText: /-0003/ })).toContainText("Cancelled");

  // The Owner closes their own till (no sales, nothing in it); the day stays open for the cashier
  await openScreen(page, "Close Day", "Close Day");
  await page.getByLabel("Cash you counted (TZS)").fill("0");
  await page.getByRole("checkbox", { name: /I have checked the payment breakdown/ }).check();
  await page.getByRole("button", { name: "Review and Close…" }).click();
  await page.getByRole("button", { name: "Yes, close my shift" }).click();
  await expect(page.getByText(/is closed\. No more sales can be added/)).toBeVisible();

  await openScreen(page, "Expenses", "Expenses");
  await page.getByLabel("Category").selectOption("Transport");
  await page.getByLabel("Amount (TZS)").fill("1000");
  await page.getByLabel("What was it for?").fill("Boda boda to the depot");
  await page.getByLabel("How was it paid?").selectOption({ label: "Cash" });
  await page.getByLabel("Where did the cash come from?").selectOption({ label: "Asha Juma's drawer (open now)" });
  await page.getByRole("button", { name: "Save Expense" }).click();
  await expect(page.getByText("Expense of TZS 1,000 saved.")).toBeVisible();

  // Stock adjustment after go-live: a crate was broken, so the count is 8 not 9
  await openScreen(page, "Stock", "Stock");
  await page.getByLabel("Quantity counted for Safari Kubwa").fill("8");
  await page.getByRole("button", { name: /Save 1 counted quantity/ }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Write the reason"); // not without a reason
  await page.getByLabel("Reason for the change").fill("One crate broken in the store room");
  await page.getByRole("button", { name: /Save 1 counted quantity/ }).click();
  const change = page.getByRole("alertdialog");
  await expect(change).toContainText("Change the stock of 1 product(s) to the counted quantities? This is recorded under your name.");
  await change.getByRole("button", { name: "Yes, change the stock" }).click();
  await expect(page.getByText("Saved the counted quantity for 1 product(s).")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "One crate broken in the store room" })).toContainText("-1");

  // Edit a product's price (confirmed), and check stock: 48 counted - 3 sold + 1 cancelled + 24 received + 1 returned = 71
  await openScreen(page, "Products", "Products");
  // The product table for today. Konyagi: counted 48 + delivered 24 + returned 1 = 73 in; 2 sold (the cancelled sale
  // is not a sale); 71 left. Sales 9,000 less the 4,500 refund; cost 3,750 a bottle; gross profit 750.
  const konyagiRow = page.getByRole("row").filter({ hasText: "Konyagi ndogo" });
  await expect(konyagiRow.getByRole("cell")).toHaveText([
    "1", "Konyagi ndogo", "Bottle", "200 ml", "71", "3,750", "4,500", "4,500", "750", /^71\b/, /Details/]);
  // Safari: 10 crates counted, 1 sold, 1 broken, 8 left; sold for 36,000, cost 34,000
  await expect(page.getByRole("row").filter({ hasText: "Safari Kubwa" }).getByRole("cell")).toHaveText([
    "2", "Safari Kubwa", /^Crate/, "500 ml", "8", "34,000", "36,000", "36,000", "2,000", /^8\b/, /Details/]);
  await expect(page.getByRole("row").filter({ hasText: /^Total for all 2 products/ })).toContainText("40,500");
  // sorting by a column
  await page.getByRole("button", { name: /^Total Sales/ }).click();
  await expect(page.getByRole("row").nth(1)).toContainText("Konyagi ndogo"); // smallest first
  await page.getByRole("button", { name: /^Total Sales/ }).click();
  await expect(page.getByRole("row").nth(1)).toContainText("Safari Kubwa"); // largest first
  // searching
  await page.getByLabel("Search").fill("kony");
  await expect(page.getByRole("row").filter({ hasText: "Safari Kubwa" })).toHaveCount(0);
  await page.getByLabel("Search").fill("");
  await expect(page.getByRole("row").filter({ hasText: "Safari Kubwa" })).toHaveCount(1);
  // export
  const tableDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: /Download for Excel/ }).click();
  expect((await tableDownload).suggestedFilename()).toMatch(/^meriba_products_.*\.csv$/);

  // Product details: the day's figures, package configuration, movement and purchase history
  await konyagiRow.getByRole("button", { name: "Details" }).click();
  const details = page.getByRole("dialog");
  await expect(details.getByRole("row").filter({ hasText: "= Total Stock" })).toContainText("73");
  await expect(details.getByRole("row").filter({ hasText: "= Closing Stock" })).toContainText("71");
  await expect(details.getByRole("row").filter({ hasText: "Gross profit" })).toContainText("TZS 750");
  await expect(details).toContainText("each bottle is 200 ml");
  await expect(details.getByRole("row").filter({ hasText: "Customer return" })).toContainText("+1");
  await expect(details.getByRole("row").filter({ hasText: "Sale cancelled" })).toContainText("+1");
  // add a package: one crate holds 12 bottles. It cannot be sold until the Owner verifies the figure.
  await details.getByLabel("Package to add").selectOption("Crate");
  await details.getByLabel("How many bottles it holds").fill("12");
  await details.getByLabel("Selling price of the package").fill("50000");
  await details.getByRole("button", { name: "Add package" }).click();
  await confirmYes(page, "Yes, add it", "one crate = 12 bottle(s)");
  const crate = details.getByRole("row").filter({ hasText: "12 bottle(s)" });
  await expect(crate).toContainText("Waiting for the Owner to verify");
  await crate.getByRole("button", { name: "Verify" }).click();
  await confirmYes(page, "Yes, verify", "holds exactly 12 bottle(s)");
  await expect(crate).toContainText("Verified");
  await expect(details).toContainText("Added package to 'Konyagi ndogo 200ml': 1 Crate = 12 Bottle(s)");
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  // Edit a product's price (confirmed)
  await page.getByRole("row").filter({ hasText: "Safari Kubwa" }).getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Selling Price (TZS)").fill("37000");
  await page.getByRole("button", { name: "Save Product" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const safari = page.getByRole("row").filter({ hasText: "Safari Kubwa" });
  await expect(safari).toContainText("37,000");
  await expect(safari).toContainText("8");

  // Add a user, then switch the account off (accounts are never deleted)
  await openScreen(page, "Users", "Users");
  await page.getByRole("button", { name: "+ Add User" }).click();
  await page.getByLabel("Username").fill("juma");
  await page.getByLabel("Full name").fill("Juma Ali");
  await page.getByLabel("First password").fill("Short1");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(/too short/i); // weak password refused, in plain words
  await page.getByLabel("First password").fill("Count-Stock-55");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const juma = page.getByRole("row").filter({ hasText: "Juma Ali" });
  await juma.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel(/^Active/).uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await confirmYes(page, "Yes, save", "Switch off Juma Ali's account?");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(juma).toContainText("Switched off");
});

test("cashier closes the day with the cash count", async ({ page }) => {
  await signIn(page, CASHIER.username, CASHIER.own);

  // The Daily Sheet, as the cashier sees it: no purchase price or profit, and a box to type the quantity sold
  await openScreen(page, "Daily Sheet", "Daily Sheet");
  await expect(page.getByRole("columnheader")).toHaveText([
    "S/N", "Details", "Opening stock", "Add Purchases", "Sales", "Closing stock", "Sales price", "Total Sales", "Stock", "Other", "Add to Sales"]);
  await expect(page.getByRole("button", { name: "Previous sheet" })).toHaveCount(0);
  const konyagi = page.getByRole("row").filter({ hasText: "Konyagi ndogo 200ml" });
  const entry = page.getByRole("dialog", { name: "Save this sale" });
  const saved = page.getByRole("dialog", { name: "Sale saved" });
  await expect(konyagi.getByRole("cell").nth(5)).toHaveText(/^71\b/);

  // One more sale first: a whole crate of Konyagi, the package the Owner configured and verified (12 bottles)
  const cart = page.getByRole("region", { name: "Current sale" });
  await addToSale(page, "Konyagi ndogo", "1");
  await cart.getByLabel(/Konyagi ndogo.* sold as/).selectOption({ label: "Crate of 12 · TZS 50,000" });
  await cart.getByRole("button", { name: /^Take payment/ }).click();
  await expect(entry.getByTestId("sale-total")).toHaveText("TZS 50,000");
  await entry.getByRole("button", { name: /^Save sale/ }).click();
  await expect(saved).toContainText("1 Crate x 50,000");
  await saved.getByRole("button", { name: "Back to the sheet" }).click();
  // the sheet counts the crate as 12 bottles: Sales 2 -> 14, Closing stock 71 -> 59
  await expect(konyagi.getByRole("cell").nth(4)).toHaveText("14");
  await expect(konyagi.getByRole("cell").nth(5)).toHaveText(/^59\b/);

  // and one bottle paid by mobile money, sold from a phone: the product list, the sale and the payment all fit the screen
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("list", { name: "Products" })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await addToSale(page, "Konyagi ndogo", "1");
  await cart.getByRole("button", { name: /^Take payment/ }).click();
  await expect(entry.getByTestId("sale-total")).toHaveText("TZS 4,500");
  await entry.getByRole("radio", { name: /Mobile Money/ }).click();
  await expect(entry.getByRole("button", { name: /^Save sale/ })).toBeDisabled(); // not until the provider is chosen
  await entry.getByRole("radio", { name: "Airtel Money" }).click();
  await entry.getByRole("button", { name: /^Save sale/ }).click();
  await saved.getByRole("button", { name: "Back to the sheet" }).click();
  await expect(page.getByText(/Saved: 1 Bottle × Konyagi ndogo 200ml, TZS 4,500\. Receipt/)).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(konyagi.getByRole("cell").nth(4)).toHaveText("15");
  await expect(konyagi.getByRole("cell").nth(5)).toHaveText(/^58\b/);

  await (await menuLink(page, "Close Day")).click();
  await expect(page.getByRole("heading", { name: "Close Day" })).toBeVisible();
  // float 100,000 + cash sales 65,000 - cash refund 4,500 - expense 1,000
  await expect(page.getByText("TZS 159,500")).toBeVisible();
  const close = page.getByRole("button", { name: "Review and Close…" });
  await expect(close).toBeDisabled();
  await page.getByLabel("Cash you counted (TZS)").fill("159000");
  await expect(page.getByText("Short by TZS 500")).toBeVisible();
  await expect(close).toBeDisabled(); // a difference needs a note
  await page.getByLabel("Cash you counted (TZS)").fill("159500");
  await expect(page.getByText("No difference")).toBeVisible();
  await expect(close).toBeDisabled(); // the payment breakdown must be checked first
  await expect(page.getByRole("table", { name: "Payments by provider" })).toContainText("M-PESA");
  await page.getByRole("checkbox", { name: /I have checked the payment breakdown/ }).check();
  await close.click();
  await page.getByRole("button", { name: "Yes, close my shift" }).click();
  await expect(page.getByText(/is closed\. No more sales can be added/)).toBeVisible();
  await expect(page.getByText("Closing cumulative sales").locator("..")).toContainText("TZS 95,000"); // 99,500 sold - 4,500 refunded

  // the old New Sale address now leads to the sheet, and a closed day's sheet takes no more sales
  await page.goto("/sale");
  await expect(page).toHaveURL(/\/sheet$/);
  await expect(page.getByText("This day is closed. The sheet is kept as it stood at closing.")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Add to Sales" })).toHaveCount(0);
});

test("owner reviews the closing and reads reports, audit history, settings and help", async ({ page }) => {
  await signIn(page, OWNER.username, OWNER.password);

  // The sidebar: four groups; only the current page's group is open; a click opens a group, a second click closes it
  const menu = page.getByRole("navigation", { name: "Main menu" });
  await expect(menu.getByRole("button")).toHaveText(["Selling", "Stock", "Money & Reports", "Admin"]);
  await expect(menu.getByRole("button", { name: "Selling" })).toHaveAttribute("aria-expanded", "true"); // Home is in it
  const admin = menu.getByRole("button", { name: "Admin" });
  await expect(menu.getByRole("link", { name: "Users" })).toBeHidden();
  await admin.click();
  await expect(menu.getByRole("link")).toHaveText(["Home", "Today's Sales", "Daily Sheet", "Close Day", "Users", "Settings", "Setup", "Help"]);
  await admin.click();
  await expect(menu.getByRole("link", { name: "Users" })).toBeHidden();
  for (const [group, links] of [["Stock", ["Products", "Stock", "Receive Stock"]], ["Money & Reports", ["Daily Closing", "Expenses", "Reports", "Audit History"]],
                                ["Admin", ["Users", "Settings", "Setup"]]] as const) {
    if ((await menu.getByRole("button", { name: group }).getAttribute("aria-expanded")) === "false") await menu.getByRole("button", { name: group }).click();
    for (const link of links) {
      await menu.getByRole("link", { name: link, exact: true }).click();
      await expect(menu.getByRole("link", { name: link, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText("This page is not available for your account")).toHaveCount(0);
    }
  }
  await page.goto("/settings"); // reached directly, its group opens by itself
  await expect(menu.getByRole("button", { name: "Admin" })).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");

  await openScreen(page, "Daily Closing", "Daily Closing");
  const shift = page.getByRole("row").filter({ hasText: "Asha Juma" }).first();
  await expect(shift).toContainText("Waiting for payment checks"); // mobile money still to be checked
  await shift.getByRole("button", { name: "Review" }).click();
  const review = page.getByRole("dialog");
  await review.getByRole("button", { name: "Approve this shift" }).click();
  await confirmYes(page, "Yes, approve", "Approve Asha Juma's shift?");
  await expect(review.getByRole("alert")).toContainText("Mobile Money"); // not until it has been checked
  await review.getByRole("checkbox").check();
  await review.getByRole("button", { name: "Approve this shift" }).click();
  await confirmYes(page, "Yes, approve");
  await expect(page.getByRole("row").filter({ hasText: "Asha Juma" }).first()).toContainText("Reviewed and approved");
  await expect(page.getByRole("row").filter({ hasText: "Closed" }).last()).toContainText("TZS 95,000");

  // The product table after the crate sale: 15 bottles sold (2 singly, a crate of 12, 1 typed on the Daily Sheet), 58 left.
  // Sales 9,000 + 50,000 + 4,500 - 4,500 refunded; cost 14 bottles at 3,750; gross profit 6,500.
  await openScreen(page, "Products", "Products");
  await expect(page.getByRole("row").filter({ hasText: "Konyagi ndogo" }).getByRole("cell")).toHaveText([
    "1", "Konyagi ndogo", "Bottle", "200 ml", "58", "3,750", "4,500", "59,000", "6,500", /^58\b/, /Details/]);

  // The Daily Sheet: the Excel worksheet's columns, in the Excel order, with the Excel sums
  await openScreen(page, "Daily Sheet", "Daily Sheet");
  await expect(page.getByText("This day is closed. The sheet is kept as it stood at closing.")).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveText([
    "S/N", "Details", "Opening stock", "Add Purchases", "Sales", "Closing stock", "Purchase price", "Sales price",
    "Total Sales", "Profit", "Stock", "T.Purchases", "Other"]);
  // Konyagi: 24 bought, 15 sold. Total Sales 15 x 4,500 = 67,500; Profit 15 x 750; Stock 58 x 4,500; T.Purchases 24 x 3,750.
  // The opening count (48) and the returned bottle are not purchases, so they show under "Other" and closing is 58.
  await expect(page.getByRole("row").filter({ hasText: "Konyagi ndogo 200ml" }).getByRole("cell")).toHaveText([
    "1", /^Konyagi ndogo 200ml/, "0", "24", "15", "58", "3,750", "4,500", /^67,500taken 59,000$/, "11,250", "261,000", "90,000", "+49"]);

  await openScreen(page, "Reports", "Reports");
  await expect(page.getByRole("heading", { level: 2, name: "Daily sales and cumulative balance" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "Total" })).toContainText("TZS 95,000");
  await page.getByLabel("Report").selectOption({ label: "Stock movement by product" });
  await expect(page.getByRole("heading", { level: 2, name: "Stock movement by product" })).toBeVisible();
  const konyagi = page.getByRole("row").filter({ hasText: "Konyagi ndogo" });
  await expect(konyagi).toContainText("58");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^meriba_stock-daily_.*\.csv$/);
  const workbook = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download Excel" }).click();
  expect((await workbook).suggestedFilename()).toMatch(/^meriba_stock-daily_.*\.xlsx$/);

  await openScreen(page, "Audit History", "Audit History");
  await expect(page.getByRole("row").filter({ hasText: "Closed business day" }).first()).toBeVisible();
  await page.getByLabel("Area").selectOption({ label: "Sales, cancellations and refunds" });
  await expect(page.getByRole("row").filter({ hasText: "Refund of 4,500" }).first()).toBeVisible();

  await openScreen(page, "Settings", "Settings");
  await expect(page.getByLabel("Bottom line of the receipt")).not.toHaveValue(""); // the saved settings have loaded
  await page.getByLabel("Bottom line of the receipt").fill("Asante sana. Karibu tena!");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  await openScreen(page, "Help", "Help");
  await expect(menu.getByRole("link", { name: "Help" })).toHaveAttribute("aria-current", "page");
  await page.getByText("The two balances, and why they differ").click();
  await expect(page.getByText(/Mobile money and bank payments are sales but are not cash/)).toBeVisible();
  // Changing your own password is reached from Help (it is no longer beside Sign out)
  await expect(page.getByRole("banner").getByRole("link", { name: "Change password" })).toHaveCount(0);
  await page.getByText("Change your password").click();
  await page.getByRole("link", { name: "Go to Change Password" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Change your password" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Help" })).toBeVisible();

  // Formal correction of the closed day: original figures kept, new closing balance shown
  await openScreen(page, "Daily Closing", "Daily Closing");
  const closedDay = page.getByRole("row").filter({ hasText: "Closed" }).last();
  await closedDay.getByRole("button", { name: "Correct…" }).click();
  const correction = page.getByRole("dialog");
  await correction.getByLabel("By how much (TZS)?").fill("500");
  await expect(correction.getByRole("button", { name: "Record this correction" })).toBeDisabled(); // a reason is required
  await correction.getByLabel("Reason").click();
  await page.keyboard.type("Refund was keyed 500 short on the day", { delay: 5 });
  await expect(correction.getByText(/New closing balance for this day: TZS 94,500/)).toBeVisible();
  await correction.getByRole("button", { name: "Record this correction" }).click();
  await confirmYes(page, "Yes, record the correction", /Reduce net sales of .* by TZS 500\?/);
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("row").filter({ hasText: "Closed" }).last()).toContainText("TZS 94,500");
});

test("owner checks the Excel workbook without saving anything", async ({ page }) => {
  test.skip(!WORKBOOK || !fs.existsSync(WORKBOOK), "the shop's workbook is not on this computer");
  await signIn(page, OWNER.username, OWNER.password);
  await page.goto("/history"); // no longer on the menu
  await expect(page.getByText("No historical data has been imported.")).toBeVisible();
  await page.getByLabel("Excel workbook (.xlsx)").setInputFiles(WORKBOOK);
  await page.getByRole("button", { name: /Step 1 · Check the file/ }).click();
  await expect(page.getByText(/This is a preview\. Nothing has been saved/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("3,503")).toBeVisible();
  await expect(page.getByRole("table").first()).toContainText("No sheets for 01 Sep to 09 Sep 2026");
  await expect(page.getByRole("table").first()).toContainText("Henken");
  await expect(page.getByRole("button", { name: /Step 2 · Import as historical reference/ })).toBeDisabled(); // backup and preview not confirmed
  await page.reload();
  await expect(page.getByText("No historical data has been imported.")).toBeVisible(); // still nothing stored
});

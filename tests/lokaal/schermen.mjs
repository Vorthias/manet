// Loopt de schermen door per rol tegen de lokale testdatabase (testmodus) en maakt schermafbeeldingen.
// Gebruik: node schermen.mjs <uitvoermap>
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const UIT = process.argv[2] || '/tmp/manetrun/shots'
const APP = 'http://localhost:5173'
const fouten = []
const browser = await chromium.launch()

async function sessie(email, opties = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...opties })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => fouten.push(`${email}: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') fouten.push(`${email}: ${m.text()}`) })
  await page.goto(APP)
  await page.fill('#email', email)
  await page.fill('#ww', 'test')
  await page.click('button:has-text("Inloggen")')
  await page.waitForSelector('nav.zij, nav[aria-label="Hoofdmenu"]', { timeout: 10000 })
  await page.waitForTimeout(800)
  return { ctx, page }
}
const foto = async (page, naam) => { await page.waitForTimeout(700); await page.screenshot({ path: `${UIT}/${naam}.png`, fullPage: true }) }
const ga = async (page, p) => { await page.goto(`${APP}/#/${p}`); await page.waitForTimeout(900) }
const tekst = async (page) => (await page.locator('main').innerText()).replace(/\s+/g, ' ')
const verwacht = (ok, wat) => { console.log(`${ok ? 'OK' : 'FOUT'} ${wat}`); if (!ok) fouten.push(wat) }

// 1. Magazijn Manager: dashboard, plattegrond, gang A-07, dock blokkeren
{
  const { ctx, page } = await sessie('mm@test')
  await foto(page, '01-manager-overzicht')
  const nav = await page.locator('nav.zij').innerText()
  verwacht(nav.includes('Plattegrond') && nav.includes('Taken') && !nav.includes('Producten'), 'manager ziet plattegrond en taken, geen producten')
  await ga(page, 'plattegrond')
  await foto(page, '02-manager-plattegrond')
  await page.locator('svg [aria-label^="A-07"]').first().click()
  await page.waitForTimeout(900)
  const d = await page.locator('aside').innerText()
  verwacht(d.includes('A-07') && d.includes('TEST-001') && d.includes('120'), 'detail A-07 toont TEST-001 met 120 stuks')
  await foto(page, '03-manager-gang-A07')
  await page.locator('svg [aria-label^="DOCK-IN-4"]').first().click()
  await page.waitForTimeout(800)
  const d2 = await page.locator('aside').innerText()
  verwacht(d2.includes('Geblokkeerd') && d2.includes('Deur defect'), 'DOCK-IN-4 geblokkeerd met reden')
  await foto(page, '04-manager-dock-geblokkeerd')
  await page.locator('svg [aria-label^="DOCK-UIT-5"]').first().click()
  await page.waitForTimeout(600)
  await page.click('aside button:has-text("Blokkeren")', { trial: true }).catch(() => {})
  verwacht(await page.locator('aside button:has-text("Blokkeren")').isDisabled(), 'blokkeren zonder reden kan niet')
  await page.fill('#reden', 'Test: laadklep controle')
  await page.click('aside button:has-text("Blokkeren")')
  await page.waitForTimeout(1200)
  verwacht((await page.locator('aside').innerText()).includes('Laadklep') || (await page.locator('aside').innerText()).includes('laadklep'), 'DOCK-UIT-5 geblokkeerd met reden')
  await page.click('aside button:has-text("Vrijgeven")')
  await page.waitForTimeout(1000)
  await ctx.close()
}

// 2. Teamleider: takenbord, toewijzen aan medewerker 2, route op de plattegrond
{
  const { ctx, page } = await sessie('tl@test')
  await foto(page, '05-teamleider-overzicht')
  await ga(page, 'taken')
  const t = await tekst(page)
  verwacht(t.includes('Wacht op toewijzing') && t.includes('Picken'), 'takenbord toont picktaak die wacht')
  const rij = page.locator('tr', { hasText: 'Wacht op toewijzing' }).first()
  await rij.click()
  await page.waitForTimeout(700)
  await foto(page, '06-teamleider-route')
  const keuze = await rij.locator('select option', { hasText: 'Medewerker 2' }).getAttribute('value')
  await rij.locator('select').selectOption(keuze)
  await page.waitForTimeout(1200)
  verwacht((await tekst(page)).includes('toegewezen'), 'taak toegewezen aan medewerker 2')
  await foto(page, '07-teamleider-na-toewijzen')
  await ctx.close()
}

// 3. Medewerker 1 op de MC2200 (4 inch, staand; viewport benaderd): picktaak uitvoeren met scans
{
  const { ctx, page } = await sessie('mw1@test', { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await foto(page, '08-mc2200-medewerker-overzicht')
  const nav = await page.locator('nav').innerText()
  verwacht(!nav.includes('Producten') && !nav.includes('Orders') && nav.includes('Scanner'), 'medewerker ziet alleen eigen werk')
  await ga(page, 'scanner')
  await foto(page, '09-mc2200-taak')
  await page.click('button:has-text("Start taak")')
  await page.waitForTimeout(1000)
  await foto(page, '10-mc2200-scan-locatie')
  await page.fill('#scan', 'A-07-01-1-1'); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
  const fout1 = await page.locator('.melding.err').count()
  verwacht(fout1 > 0, 'verkeerde locatie geweigerd (taak is P-03)')
  await page.fill('#scan', 'P-03-02-1-1'); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
  await page.fill('#scan', '2000000000015'); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
  verwacht((await page.locator('.melding.err').innerText().catch(() => '')).includes('niet TEST-003'), 'verkeerd artikel geweigerd')
  await page.fill('#scan', '2000000000039'); await page.keyboard.press('Enter'); await page.waitForTimeout(500)
  await foto(page, '11-mc2200-aantal')
  for (let i = 0; i < 19; i++) await page.click('button[aria-label="Een meer"]')
  await page.click('button:has-text("Bevestig 20")')
  await page.waitForTimeout(500)
  const doel = await page.locator('.regel.actief').innerText().catch(() => '')
  if (doel.includes('Scan doel')) { await page.fill('#scan', doel.split('\n')[1].trim()); await page.keyboard.press('Enter') }
  await page.waitForTimeout(2500)
  await foto(page, '12-mc2200-geboekt')
  await page.click('button:has-text("Taak afronden")').catch(() => fouten.push('geen knop Taak afronden'))
  await page.waitForTimeout(1500)
  await foto(page, '13-mc2200-afgerond')
  verwacht((await tekst(page)).includes('Taak afgerond') || (await tekst(page)).includes('Geen taak') || (await tekst(page)).includes('Controle na picken'), 'taak afgerond, volgende stap klaar')
  await ctx.close()
}

// 4. Kantoor: orders volgen en de derde order controleren en vrijgeven
{
  const { ctx, page } = await sessie('kantoor@test')
  await foto(page, '14-kantoor-overzicht')
  await ga(page, 'orders')
  await foto(page, '15-kantoor-orders')
  const t = await tekst(page)
  verwacht(t.includes('Ingediend') && t.includes('Vrijgegeven'), 'orders tonen status per stap')
  await page.locator('button:has-text("Controleren")').first().click(); await page.waitForTimeout(1000)
  await page.locator('button:has-text("Vrijgeven")').first().click(); await page.waitForTimeout(1000)
  verwacht((await tekst(page)).includes('picktaak staat klaar'), 'kantoor geeft order vrij, picktaak klaar')
  await ga(page, 'producten')
  const p = await tekst(page)
  verwacht(p.includes('TEST-001') && p.includes('Inkoopprijs') === false, 'kantoor ziet producten, geen inkoopprijs-invoer')
  await foto(page, '16-kantoor-producten')
  await ctx.close()
}

// 5. Eigenaar: platformrechten apart, product invoeren met ongeldige en geldige barcode
{
  const { ctx, page } = await sessie('eigenaar@test')
  await foto(page, '17-eigenaar-overzicht')
  const nav = await page.locator('nav.zij').innerText()
  verwacht(nav.includes('Platformbeheerder') && nav.includes('Accounts') && nav.includes('Eigenaar groothandel'), 'eigenaar ziet platformrechten en groothandelsrol apart')
  await ga(page, 'producten')
  await page.click('button:has-text("Product toevoegen")')
  await page.fill('#p-sku', 'TEST-004'); await page.fill('#p-naam', 'Testartikel D (fictief)')
  await page.fill('[aria-label="Barcode 1"]', '2000000000016')
  verwacht(await page.locator('button:has-text("Product opslaan")').isDisabled(), 'ongeldig controlecijfer blokkeert opslaan')
  await foto(page, '18-eigenaar-product-ongeldige-barcode')
  await page.fill('[aria-label="Barcode 1"]', '00000000123457')
  await page.selectOption('[aria-label="Soort barcode 1"]', 'gtin14')
  await page.fill('#p-ink', '10,50'); await page.fill('#p-vk', '15,75')
  await page.click('button:has-text("Product opslaan")'); await page.waitForTimeout(1200)
  const t = await tekst(page)
  verwacht(t.includes('TEST-004') && t.includes('00000000123457') && t.includes('10,50 MAD') && t.includes('15,75 MAD'), 'product opgeslagen met voorloopnullen en aparte prijzen')
  await foto(page, '19-eigenaar-producten')
  await ctx.close()
}

// 6. Planner: docks en transport
{
  const { ctx, page } = await sessie('plan@test')
  await ga(page, 'transport')
  await page.waitForSelector('text=DOCK-IN-2', { timeout: 15000 })
  const t = await tekst(page)
  verwacht(t.includes('DOCK-IN-2') && t.includes('Gepland') && t.includes('Geblokkeerd'), 'planner ziet dockstatus')
  await foto(page, '20-planner-docks')
  await ctx.close()
}

// 7. Winkel ziet geen DC
{
  const { ctx, page } = await sessie('winkel@test')
  const nav = await page.locator('nav.zij').innerText()
  verwacht(!nav.includes('Plattegrond') && !nav.includes('Taken'), 'winkel ziet geen plattegrond of taken')
  await ctx.close()
}

await browser.close()
console.log(fouten.length ? `\nFOUTEN (${fouten.length}):\n` + fouten.join('\n') : '\nGeen fouten in de browser.')

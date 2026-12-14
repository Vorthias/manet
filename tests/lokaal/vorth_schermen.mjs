// ALLEEN VOOR LOKAAL TESTEN. Loopt MANET door zoals het in het Vorth-portaal zit, per rol, tegen de lokale
// testdatabase (testmodus, fictieve gegevens) via supabase_shim.mjs, en maakt schermafbeeldingen.
// Vooraf: de shim draait (SHIM_VORTH_EIGENAAR=eigenaar@test) en Vorth draait op poort 3000 met
// NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321.
// Gebruik: node vorth_schermen.mjs <uitvoermap>
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const UIT = process.argv[2] || '/tmp/manetrun/vorth-shots'
const APP = process.env.VORTH_URL || 'http://127.0.0.1:3000'
const fouten = []
const browser = await chromium.launch()
const MC2200 = { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const TABLET = { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }

async function sessie(email, opties = {}, verder = '/manet') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...opties })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => fouten.push(`${email}: ${e.message}`))
  // Een geweigerde aanroep (400) is soms precies wat de test controleert; die staat dan als OK in de lijst. Andere fouten tellen.
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|status of 400/.test(m.text())) fouten.push(`${email}: ${m.text()}`) })
  await page.goto(`${APP}/login?verder=${encodeURIComponent(verder)}`)
  await page.fill('input[name="email"]', email)
  await page.fill('input[name="wachtwoord"]', 'test')
  await page.locator('form button[type="submit"], form button:not([type])').first().click()
  await page.waitForURL(/\/manet/, { timeout: 15000 })
  await page.waitForSelector('.manet .kop, .manet .melding', { timeout: 15000 })
  await page.waitForTimeout(800)
  return { ctx, page }
}
const foto = async (page, naam) => { await page.waitForTimeout(700); await page.screenshot({ path: `${UIT}/${naam}.png`, fullPage: true }) }
const ga = async (page, p) => { await page.goto(`${APP}/manet/${p}`); await page.waitForSelector('.manet .kop', { timeout: 15000 }); await page.waitForTimeout(1000) }
const tekst = async (page) => (await page.locator('.manet').innerText()).replace(/\s+/g, ' ')
const menu = async (page) => {
  if (await page.locator('nav.vorth-zijbalk').isVisible()) return (await page.locator('nav.vorth-zijbalk').innerText()).replace(/\s+/g, ' ')
  await page.click('button[aria-controls="vorth-mobiel-menu"]')
  await page.waitForTimeout(400)
  const t = (await page.locator('#vorth-mobiel-menu').innerText()).replace(/\s+/g, ' ')
  await page.click('button[aria-controls="vorth-mobiel-menu"]')
  return t
}
const verwacht = (ok, wat) => { console.log(`${ok ? 'OK' : 'FOUT'} ${wat}`); if (!ok) fouten.push(wat) }

// 1. Eigenaar: Vorth-eigenaar, platformbeheerder en eigenaar groothandel; rechten apart zichtbaar; inrichten
{
  const { ctx, page } = await sessie('eigenaar@test')
  await foto(page, '01-eigenaar-overzicht')
  const nav = await menu(page)
  verwacht(nav.includes('Portaal') && nav.includes('Boekhouding') && nav.includes('MANET') && nav.includes('Inrichten en accounts'), 'eigenaar ziet Vorth en MANET in één menu')
  const rechten = await page.locator('.manet .rechten').innerText()
  verwacht(rechten.includes('Platformbeheerder') && /Eigenaar/.test(rechten), 'platformbeheer en eigenaarsrol staan apart')
  await ga(page, 'beheer')
  let t = await tekst(page)
  verwacht(t.includes('Organisaties') && t.includes('Ingelezen') && t.includes('Outlook nog niet gekoppeld'), 'inrichtscherm toont organisaties, plattegrond ingelezen en Outlook niet gekoppeld')
  await foto(page, '02-eigenaar-inrichten')
  await page.fill('#org-naam', 'Voorbeeldvervoerder (test)')
  await page.selectOption('#org-soort', 'vervoerder')
  await page.selectOption('#org-land', 'MA')
  await page.click('button:has-text("Organisatie toevoegen")')
  await page.waitForTimeout(1500)
  t = await tekst(page)
  verwacht(t.includes('Voorbeeldvervoerder (test) staat erin') && t.includes('Transport en logistiek'), 'organisatie toegevoegd')
  await page.fill('#acc-email', 'bestaat-niet@test')
  await page.selectOption('#acc-org', { label: 'Voorbeeldvervoerder (test)' })
  await page.locator('#acc-rol').selectOption({ label: 'Chauffeur' })
  await page.click('button:has-text("Rol geven")')
  await page.waitForTimeout(1200)
  verwacht((await tekst(page)).includes('Geen account met dit e-mailadres'), 'rol geven aan onbekend account wordt geweigerd met uitleg')
  await page.fill('#acc-email', 'ch@test')
  await page.click('button:has-text("Rol geven")')
  await page.waitForTimeout(1500)
  verwacht((await tekst(page)).includes('ch@test heeft nu deze rol'), 'bestaand account krijgt een rol')
  await foto(page, '03-eigenaar-rol-gegeven')
  await ga(page, 'producten')
  await page.click('button:has-text("Product toevoegen")')
  await page.fill('#p-sku', 'TEST-004'); await page.fill('#p-naam', 'Testartikel D (fictief)')
  await page.fill('[aria-label="Barcode 1"]', '2000000000016')
  verwacht(await page.locator('button:has-text("Product opslaan")').isDisabled(), 'ongeldig controlecijfer blokkeert opslaan')
  await page.fill('[aria-label="Barcode 1"]', '00000000123457')
  await page.selectOption('[aria-label="Soort barcode 1"]', 'gtin14')
  await page.fill('#p-ink', '10,50'); await page.fill('#p-vk', '15,75')
  await page.click('button:has-text("Product opslaan")'); await page.waitForTimeout(1500)
  t = await tekst(page)
  verwacht(t.includes('TEST-004') && t.includes('00000000123457') && t.includes('10,50 MAD') && t.includes('15,75 MAD'), 'product opgeslagen met voorloopnullen en aparte prijzen')
  await foto(page, '04-eigenaar-producten')
  await ctx.close()
}

// 2. Magazijn Manager (alleen MANET): plattegrond, gang A-07, dock blokkeren met reden
{
  const { ctx, page } = await sessie('mm@test', {}, '/')
  verwacht(page.url().endsWith('/manet'), 'iemand zonder Vorth-administratie gaat vanaf de startpagina naar MANET')
  const nav = await menu(page)
  verwacht(nav.includes('Plattegrond') && nav.includes('Taken') && !nav.includes('Boekhouding') && !nav.includes('Producten en leveranciers'), 'manager ziet alleen MANET: plattegrond en taken, geen boekhouding of producten')
  await foto(page, '05-manager-overzicht')
  await ga(page, 'plattegrond')
  await page.waitForSelector('.plan svg', { timeout: 15000 })
  await foto(page, '06-manager-plattegrond')
  await page.locator('svg [aria-label^="A-07"]').first().click()
  await page.waitForTimeout(1000)
  const d = await page.locator('aside').last().innerText()
  verwacht(d.includes('A-07') && d.includes('TEST-001') && d.includes('120'), 'detail A-07 toont TEST-001 met 120 stuks')
  await page.locator('svg [aria-label^="DOCK-IN-4"]').first().click()
  await page.waitForTimeout(900)
  const d2 = await page.locator('aside').last().innerText()
  verwacht(d2.includes('Geblokkeerd') && d2.includes('Deur defect'), 'DOCK-IN-4 geblokkeerd met reden')
  await foto(page, '07-manager-dock-geblokkeerd')
  await page.locator('svg [aria-label^="DOCK-UIT-5"]').first().click()
  await page.waitForTimeout(700)
  verwacht(await page.locator('aside button:has-text("Blokkeren")').isDisabled(), 'blokkeren zonder reden kan niet')
  await page.fill('#reden', 'Test: laadklep controle')
  await page.click('aside button:has-text("Blokkeren")')
  await page.waitForTimeout(1300)
  verwacht(/laadklep/i.test(await page.locator('aside').last().innerText()), 'DOCK-UIT-5 geblokkeerd met reden')
  await page.click('aside button:has-text("Vrijgeven")')
  await page.waitForTimeout(1000)
  await ga(page, 'beheer')
  verwacht((await tekst(page)).includes('hoort niet bij jouw rol'), 'manager kan het inrichtscherm niet openen')
  await ctx.close()
}

// 3. Teamleider op een tablet: takenbord, toewijzen, route op de plattegrond
{
  const { ctx, page } = await sessie('tl@test', TABLET)
  await ga(page, 'taken')
  const t = await tekst(page)
  verwacht(t.includes('Wacht op toewijzing') && t.includes('Picken'), 'takenbord toont picktaak die wacht')
  const rij = page.locator('tr', { hasText: 'Wacht op toewijzing' }).first()
  await rij.click()
  await page.waitForTimeout(800)
  await foto(page, '08-tablet-teamleider-route')
  const keuze = await rij.locator('select option', { hasText: 'Medewerker 2' }).getAttribute('value')
  await rij.locator('select').selectOption(keuze)
  await page.waitForTimeout(1300)
  verwacht((await tekst(page)).includes('toegewezen'), 'taak toegewezen aan medewerker 2')
  verwacht(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'takenbord past in de breedte van de tablet')
  await ctx.close()
}

// 4. Medewerker 1 op de MC2200 (4 inch, staand; viewport benaderd): picktaak met scans
{
  const { ctx, page } = await sessie('mw1@test', MC2200, '/')
  await foto(page, '09-mc2200-overzicht')
  const nav = await menu(page)
  verwacht(nav.includes('Scanner') && !nav.includes('Orders') && !nav.includes('Producten en leveranciers') && !nav.includes('Portaal'), 'medewerker ziet alleen eigen werk')
  await page.click('button[aria-controls="vorth-mobiel-menu"]')
  await page.waitForTimeout(300)
  await foto(page, '10-mc2200-menu-open')
  await page.click('#vorth-mobiel-menu a:has-text("Scanner")')
  await page.waitForURL(/\/manet\/scanner$/)
  await page.waitForTimeout(1200)
  verwacht(await page.locator('#vorth-mobiel-menu').isHidden(), 'menu gaat dicht na kiezen')
  await foto(page, '11-mc2200-taak')
  await page.click('button:has-text("Start taak")')
  await page.waitForTimeout(1000)
  await page.fill('#scan', 'A-07-01-1-1'); await page.keyboard.press('Enter'); await page.waitForTimeout(600)
  verwacht(await page.locator('.melding.err').count() > 0, 'verkeerde locatie geweigerd (taak is P-03)')
  await page.fill('#scan', 'P-03-02-1-1'); await page.keyboard.press('Enter'); await page.waitForTimeout(600)
  await page.fill('#scan', '2000000000015'); await page.keyboard.press('Enter'); await page.waitForTimeout(600)
  verwacht((await page.locator('.melding.err').innerText().catch(() => '')).includes('niet TEST-003'), 'verkeerd artikel geweigerd')
  await page.fill('#scan', '2000000000039'); await page.keyboard.press('Enter'); await page.waitForTimeout(600)
  await foto(page, '12-mc2200-aantal')
  for (let i = 0; i < 19; i++) await page.click('button[aria-label="Een meer"]')
  await page.click('button:has-text("Bevestig 20")')
  await page.waitForTimeout(600)
  const doel = await page.locator('.regel.actief').innerText().catch(() => '')
  if (/scan doel/i.test(doel)) { await page.fill('#scan', doel.split('\n')[1].trim()); await page.keyboard.press('Enter') }
  await page.waitForTimeout(2500)
  await page.click('button:has-text("Taak afronden")').catch(() => fouten.push('geen knop Taak afronden'))
  await page.waitForTimeout(1500)
  await foto(page, '13-mc2200-afgerond')
  const na = await tekst(page)
  verwacht(na.includes('Taak afgerond') || na.includes('Geen taak') || na.includes('Controle na picken'), 'taak afgerond, volgende stap klaar')
  const breed = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  verwacht(breed, 'scannerscherm past in de breedte van de MC2200')
  await ctx.close()
}

// 5. Kantoor: order controleren en vrijgeven
{
  const { ctx, page } = await sessie('kantoor@test')
  await ga(page, 'orders')
  await foto(page, '14-kantoor-orders')
  const t = await tekst(page)
  verwacht(t.includes('Ingediend') && t.includes('Vrijgegeven'), 'orders tonen status per stap')
  await page.locator('.manet button:has-text("Controleren")').first().click(); await page.waitForTimeout(1200)
  await page.locator('.manet button:has-text("Vrijgeven")').first().click(); await page.waitForTimeout(1200)
  verwacht((await tekst(page)).includes('picktaak staat klaar'), 'kantoor geeft order vrij, picktaak klaar')
  await ctx.close()
}

// 6. Planner: docks en transport
{
  const { ctx, page } = await sessie('plan@test')
  await ga(page, 'transport')
  await page.waitForSelector('text=DOCK-IN-2', { timeout: 15000 })
  const t = await tekst(page)
  verwacht(t.includes('DOCK-IN-2') && t.includes('Gepland') && t.includes('Geblokkeerd'), 'planner ziet dockstatus')
  await foto(page, '15-planner-docks')
  await ctx.close()
}

// 7. Chauffeur op een telefoon: alleen eigen ritten
{
  const { ctx, page } = await sessie('ch@test', MC2200)
  const nav = await menu(page)
  verwacht(!nav.includes('Plattegrond') && !nav.includes('Orders') && !nav.includes('Producten en leveranciers'), 'chauffeur ziet geen plattegrond, orders of producten')
  await foto(page, '16-telefoon-chauffeur')
  await ctx.close()
}

// 8. Winkel ziet geen DC
{
  const { ctx, page } = await sessie('winkel@test')
  const nav = await menu(page)
  verwacht(!nav.includes('Plattegrond') && !nav.includes('Taken'), 'winkel ziet geen plattegrond of taken')
  await ctx.close()
}

await browser.close()
console.log(fouten.length ? `\nFOUTEN (${fouten.length}):\n` + fouten.join('\n') : '\nGeen fouten in de browser.')

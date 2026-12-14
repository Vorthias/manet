-- MANET: vaste zoekpad voor de vier hulpfuncties die er nog geen hadden (eis, gtin_geldig, heeft_recht,
-- niveau_waarde). Zonder vaste zoekpad kan een functie een andere functie of operator met dezelfde naam
-- oppikken; de beveiligingscontrole van Supabase meldt dat ("function_search_path_mutable").
-- De functies gebruiken alleen ingebouwde functies of volledig benoemde manet-functies, dus een lege zoekpad volstaat.
alter function manet.eis(boolean, text) set search_path = '';
alter function manet.gtin_geldig(text) set search_path = '';
alter function manet.heeft_recht(uuid, text, text) set search_path = '';
alter function manet.niveau_waarde(text) set search_path = '';

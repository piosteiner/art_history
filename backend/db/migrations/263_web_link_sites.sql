-- 263: what kind of page an artwork's web page is, when it is not the holder's own (owner 2026-12-02).
-- "View at …" normally leads to the holder's own page. Where the holder has none, the web page may be the state
-- heritage register's record (Japan's Agency for Cultural Affairs, the Korea Heritage Service, Italy's Catalogo
-- generale, France's POP) — or, if nothing else can be found, a portal record (the Deutsche Digitale Bibliothek,
-- Art Platform Japan …). The visitor should see which kind of link it is before clicking: the sites are listed here
-- by host, the API gives an artwork's `web_site` (name, kind, note) from its web_url, the site words the link by it.
-- A site not listed = the holder's own page (or its museums' shared database, like ColBase).

CREATE TABLE web_link_sites (
  host text PRIMARY KEY CHECK (host = lower(host) AND host !~ '^www\.' AND host !~ '[/:]'),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('heritage_register', 'portal')),
  note text                -- what the site is, a few words for the line under the link
);
COMMENT ON TABLE web_link_sites IS 'Sites whose pages are not a holder''s own: a state heritage register or a portal (263). Matched by host, without www.';

INSERT INTO web_link_sites (host, name, kind, note) VALUES
  ('kunishitei.bunka.go.jp', 'Agency for Cultural Affairs', 'heritage_register', 'Japan’s database of designated cultural properties'),
  ('online.bunka.go.jp', 'Cultural Heritage Online', 'heritage_register', 'Japan’s Agency for Cultural Affairs'),
  ('heritage.go.kr', 'Korea Heritage Service', 'heritage_register', 'Korea’s register of designated heritage'),
  ('catalogo.beniculturali.it', 'Catalogo generale dei Beni Culturali', 'heritage_register', 'Italy’s national heritage catalogue'),
  ('pop.culture.gouv.fr', 'POP – Plateforme ouverte du patrimoine', 'heritage_register', 'France’s national heritage database'),
  ('artplatform.go.jp', 'Art Platform Japan', 'portal', 'Japan’s national portal for museum collections'),
  ('deutsche-digitale-bibliothek.de', 'Deutsche Digitale Bibliothek', 'portal', 'Germany’s national portal for cultural heritage'),
  ('europeana.eu', 'Europeana', 'portal', 'Europe’s portal for cultural heritage'),
  ('kulturerbe.niedersachsen.de', 'Kulturerbe Niedersachsen', 'portal', 'Lower Saxony’s portal for cultural heritage'),
  ('kulturpool.at', 'Kulturpool', 'portal', 'Austria’s portal for cultural heritage');

-- the site of a web address, or null (the holder's own page)
CREATE FUNCTION web_link_site(url text) RETURNS jsonb LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('name', s.name, 'kind', s.kind, 'note', s.note)
  FROM web_link_sites s
  WHERE s.host = regexp_replace(lower(substring(url FROM '^https?://([^/:?#]+)')), '^www\.', '')
$$;

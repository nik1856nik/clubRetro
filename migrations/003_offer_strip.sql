-- Homepage copy only. Prices and the existing banner settings are unaffected.
CREATE TABLE club_retro.homepage_offer_strip (
  id integer PRIMARY KEY CHECK (id = 1),
  details jsonb NOT NULL CHECK (
    jsonb_typeof(details) = 'object'
    AND jsonb_typeof(details->'enabled') = 'boolean'
    AND details ?& ARRAY['enabled','title','message','linkText','linkUrl']
  )
);
ALTER TABLE club_retro.homepage_offer_strip ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON club_retro.homepage_offer_strip FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.catalog_save_offer_strip(actor uuid, payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT club_retro.is_owner(actor) THEN
    RAISE EXCEPTION 'Owner access required' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(734921);
  INSERT INTO club_retro.homepage_offer_strip VALUES (1, payload)
    ON CONFLICT (id) DO UPDATE SET details = excluded.details;
  RETURN payload;
END $$;
REVOKE ALL ON FUNCTION public.catalog_save_offer_strip(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_save_offer_strip(uuid,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.get_catalog() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'products', COALESCE((SELECT jsonb_agg(jsonb_build_object('slug',slug,'details',details) ORDER BY position) FROM club_retro.jerseys WHERE published),'[]'),
    'filters', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name) ORDER BY f.name_key) FROM club_retro.store_filters f WHERE EXISTS(
      SELECT 1 FROM club_retro.jerseys j WHERE j.published AND COALESCE(j.details->'filterIds','[]') @> jsonb_build_array(f.id))),'[]'),
    'footer', (SELECT details FROM club_retro.homepage_footer WHERE id=1),
    'banner', club_retro.active_banner(),
    'offerStrip', (SELECT details FROM club_retro.homepage_offer_strip WHERE id=1 AND details->>'enabled'='true'))
$$;

CREATE OR REPLACE FUNCTION public.catalog_snapshot(actor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT club_retro.is_owner(actor) THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'products',COALESCE((SELECT jsonb_agg(jsonb_build_object('slug',slug,'details',details) ORDER BY position) FROM club_retro.jerseys),'[]'),
    'filters',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name_key) FROM club_retro.store_filters),'[]'),
    'photos',COALESCE((SELECT jsonb_agg(filename) FROM club_retro.photos),'[]'),
    'footer',(SELECT details FROM club_retro.homepage_footer WHERE id=1),
    'banner',(SELECT details FROM club_retro.homepage_banner WHERE id=1),
    'hasBanner',EXISTS(SELECT 1 FROM club_retro.homepage_banner WHERE id=1),
    'offerStrip',(SELECT details FROM club_retro.homepage_offer_strip WHERE id=1));
END $$;
-- Existing grants on get_catalog/catalog_snapshot are preserved by CREATE OR REPLACE.
NOTIFY pgrst, 'reload schema';

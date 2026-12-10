-- Additive cutover: 001 remains immutable so existing imports/checksums stay valid.
CREATE TABLE club_retro.owner_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
REVOKE ALL ON club_retro.owner_users FROM PUBLIC, anon, authenticated;

CREATE FUNCTION club_retro.is_owner(candidate uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT candidate IS NOT NULL AND EXISTS(SELECT 1 FROM club_retro.owner_users WHERE user_id=candidate)
$$;
REVOKE ALL ON FUNCTION club_retro.is_owner(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.catalog_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT club_retro.is_owner(auth.uid())
$$;
REVOKE ALL ON FUNCTION public.catalog_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.catalog_owner() TO authenticated;

CREATE FUNCTION club_retro.active_banner() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE b jsonb; deals jsonb;
BEGIN
  SELECT details INTO b FROM club_retro.homepage_banner WHERE id=1;
  IF b IS NULL OR NOT COALESCE((b->>'enabled')::boolean,false) THEN RETURN NULL; END IF;
  IF COALESCE(b->>'linkType','jersey')='saved-filter' THEN
    IF NOT EXISTS(SELECT 1 FROM club_retro.store_filters f WHERE f.id=(b->>'filterId')::integer AND EXISTS(
      SELECT 1 FROM club_retro.jerseys j WHERE j.published AND COALESCE(j.details->'filterIds','[]') @> jsonb_build_array(f.id))) THEN RETURN NULL; END IF;
    RETURN b || '{"jerseySlug":"","dealJerseySlugs":[]}'::jsonb;
  ELSIF b->>'linkType'='store-filter' THEN
    SELECT COALESCE(jsonb_agg(value ORDER BY ordinality),'[]') INTO deals
      FROM jsonb_array_elements_text(COALESCE(b->'dealJerseySlugs','[]')) WITH ORDINALITY a(value,ordinality)
      WHERE EXISTS(SELECT 1 FROM club_retro.jerseys j WHERE j.slug=a.value AND j.published);
    IF jsonb_array_length(deals)=0 THEN RETURN NULL; END IF;
    RETURN b || jsonb_build_object('jerseySlug','','dealJerseySlugs',deals,'filterId',NULL);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM club_retro.jerseys WHERE slug=b->>'jerseySlug' AND published) THEN RETURN NULL; END IF;
  RETURN b || '{"dealJerseySlugs":[],"filterId":null}'::jsonb;
END $$;
REVOKE ALL ON FUNCTION club_retro.active_banner() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_catalog() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'products', COALESCE((SELECT jsonb_agg(jsonb_build_object('slug',slug,'details',details) ORDER BY position) FROM club_retro.jerseys WHERE published),'[]'),
    'filters', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name) ORDER BY f.name_key) FROM club_retro.store_filters f WHERE EXISTS(
      SELECT 1 FROM club_retro.jerseys j WHERE j.published AND COALESCE(j.details->'filterIds','[]') @> jsonb_build_array(f.id))),'[]'),
    'footer', (SELECT details FROM club_retro.homepage_footer WHERE id=1),
    'banner', club_retro.active_banner())
$$;
REVOKE ALL ON FUNCTION public.get_catalog() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_catalog() TO anon, authenticated;

CREATE FUNCTION public.catalog_snapshot(actor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT club_retro.is_owner(actor) THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object(
    'products',COALESCE((SELECT jsonb_agg(jsonb_build_object('slug',slug,'details',details) ORDER BY position) FROM club_retro.jerseys),'[]'),
    'filters',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name_key) FROM club_retro.store_filters),'[]'),
    'photos',COALESCE((SELECT jsonb_agg(filename) FROM club_retro.photos),'[]'),
    'footer',(SELECT details FROM club_retro.homepage_footer WHERE id=1),
    'banner',(SELECT details FROM club_retro.homepage_banner WHERE id=1),
    'hasBanner',EXISTS(SELECT 1 FROM club_retro.homepage_banner WHERE id=1));
END $$;
REVOKE ALL ON FUNCTION public.catalog_snapshot(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_snapshot(uuid) TO service_role;

CREATE FUNCTION public.catalog_mutate(actor uuid, action text, payload jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r jsonb; s text; base text; suffix integer:=2; f record; b jsonb; pending club_retro.pending_uploads; item text;
BEGIN
  IF NOT club_retro.is_owner(actor) THEN RAISE EXCEPTION 'Owner access required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(734921);
  IF action='save_product' THEN
    r:=payload->'record'; s:=payload->>'slug';
    IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR jsonb_typeof(r->'published') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(r->'gallery') IS DISTINCT FROM 'array' OR jsonb_typeof(r->'filterIds') IS DISTINCT FROM 'array'
      THEN RAISE EXCEPTION 'Invalid product' USING ERRCODE='22023'; END IF;
    IF jsonb_array_length(r->'gallery')>8 OR ((r->>'published')::boolean AND r->>'cover' IS NULL)
      OR (r->>'cover' IS NOT NULL AND NOT (r->'gallery' @> jsonb_build_array(r->>'cover')))
      THEN RAISE EXCEPTION 'Invalid cover or gallery' USING ERRCODE='22023'; END IF;
    FOR item IN SELECT jsonb_array_elements_text(r->'gallery') LOOP
      IF item LIKE '/uploads/%' AND NOT EXISTS(SELECT 1 FROM club_retro.photos WHERE '/uploads/'||filename=item) THEN
        RAISE EXCEPTION 'Unverified photo' USING ERRCODE='22023'; END IF;
    END LOOP;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(r->'filterIds') a(value) WHERE NOT EXISTS(
      SELECT 1 FROM club_retro.store_filters WHERE id=a.value::integer)) THEN RAISE EXCEPTION 'Unknown filter' USING ERRCODE='22023'; END IF;
    IF s IS NOT NULL THEN
      UPDATE club_retro.jerseys SET published=(r->>'published')::boolean,details=r WHERE slug=s;
      IF NOT FOUND THEN RAISE EXCEPTION 'Jersey not found' USING ERRCODE='P0002'; END IF;
    ELSE
      base:=payload->>'baseSlug';
      IF base IS NULL OR base !~ '^[a-z0-9][a-z0-9-]{0,74}$' THEN RAISE EXCEPTION 'Invalid slug' USING ERRCODE='22023'; END IF;
      s:=base;
      WHILE EXISTS(SELECT 1 FROM club_retro.jerseys WHERE slug=s UNION ALL SELECT 1 FROM club_retro.removed_jerseys WHERE slug=s) LOOP
        s:=base||'-'||suffix; suffix:=suffix+1;
      END LOOP;
      INSERT INTO club_retro.jerseys(slug,published,details) VALUES(s,(r->>'published')::boolean,r);
    END IF;
    RETURN jsonb_build_object('slug',s,'details',r);
  ELSIF action='unpublish' THEN
    UPDATE club_retro.jerseys SET published=false,details=jsonb_set(details,'{published}','false') WHERE slug=payload->>'slug' RETURNING slug,details INTO f;
    IF NOT FOUND THEN RAISE EXCEPTION 'Jersey not found' USING ERRCODE='P0002'; END IF;
    RETURN to_jsonb(f);
  ELSIF action='remove_product' THEN
    s:=payload->>'slug';
    DELETE FROM club_retro.jerseys WHERE slug=s;
    IF NOT FOUND THEN RETURN NULL; END IF;
    INSERT INTO club_retro.removed_jerseys VALUES(s) ON CONFLICT DO NOTHING;
    SELECT details INTO b FROM club_retro.homepage_banner WHERE id=1;
    IF b->>'jerseySlug'=s THEN b:=jsonb_set(b,'{jerseySlug}','""'); END IF;
    IF b IS NOT NULL THEN
      SELECT COALESCE(jsonb_agg(value ORDER BY ordinality),'[]') INTO r FROM jsonb_array_elements_text(COALESCE(b->'dealJerseySlugs','[]')) WITH ORDINALITY a(value,ordinality) WHERE value<>s;
      UPDATE club_retro.homepage_banner SET details=jsonb_set(b,'{dealJerseySlugs}',r) WHERE id=1;
    END IF;
    RETURN NULL;
  ELSIF action='save_filter' THEN
    IF payload->>'id' IS NULL THEN
      INSERT INTO club_retro.store_filters(name,name_key) VALUES(payload->>'name',payload->>'nameKey') RETURNING id,name INTO f;
    ELSE
      UPDATE club_retro.store_filters SET name=payload->>'name',name_key=payload->>'nameKey' WHERE id=(payload->>'id')::integer RETURNING id,name INTO f;
      IF NOT FOUND THEN RAISE EXCEPTION 'Store filter not found' USING ERRCODE='P0002'; END IF;
    END IF;
    RETURN to_jsonb(f);
  ELSIF action='save_footer' THEN
    INSERT INTO club_retro.homepage_footer VALUES(1,payload) ON CONFLICT(id) DO UPDATE SET details=excluded.details;
    RETURN payload;
  ELSIF action='save_banner' THEN
    -- Repeat reference checks under the same catalog lock as product changes.
    IF payload->>'artworkUrl' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM club_retro.photos WHERE '/uploads/'||filename=payload->>'artworkUrl') THEN
      RAISE EXCEPTION 'Unverified banner photo' USING ERRCODE='22023'; END IF;
    IF payload->>'jerseySlug' IS NOT NULL AND payload->>'jerseySlug'<>'' AND NOT EXISTS(
      SELECT 1 FROM club_retro.jerseys WHERE slug=payload->>'jerseySlug' AND (NOT (payload->>'enabled')::boolean OR payload->>'linkType'<>'jersey' OR published)) THEN
      RAISE EXCEPTION 'Jersey not found or unpublished' USING ERRCODE='22023'; END IF;
    IF payload->>'filterId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM club_retro.store_filters WHERE id=(payload->>'filterId')::integer) THEN
      RAISE EXCEPTION 'Unknown filter' USING ERRCODE='22023'; END IF;
    FOR item IN SELECT jsonb_array_elements_text(COALESCE(payload->'dealJerseySlugs','[]')) LOOP
      IF NOT EXISTS(SELECT 1 FROM club_retro.jerseys WHERE slug=item AND (NOT (payload->>'enabled')::boolean OR payload->>'linkType'<>'store-filter' OR published)) THEN
        RAISE EXCEPTION 'Unknown or unpublished deal jersey' USING ERRCODE='22023'; END IF;
    END LOOP;
    INSERT INTO club_retro.homepage_banner VALUES(1,payload) ON CONFLICT(id) DO UPDATE SET details=excluded.details;
    RETURN payload;
  ELSIF action='remove_banner' THEN
    DELETE FROM club_retro.homepage_banner; RETURN NULL;
  ELSIF action='reserve_upload' THEN
    INSERT INTO club_retro.pending_uploads(id,filename,owner,mime,size,created)
      VALUES((payload->>'id')::uuid,payload->>'filename',actor::text,payload->>'mime',(payload->>'size')::integer,(extract(epoch FROM now())*1000)::bigint);
    RETURN payload;
  ELSIF action IN ('upload_info','complete_upload') THEN
    SELECT * INTO pending FROM club_retro.pending_uploads WHERE id=(payload->>'id')::uuid AND owner=actor::text FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Upload not found' USING ERRCODE='P0002'; END IF;
    IF action='complete_upload' AND NOT pending.completed THEN
      IF pending.created < (extract(epoch FROM now())*1000)::bigint-7200000 THEN RAISE EXCEPTION 'Upload expired' USING ERRCODE='22023'; END IF;
      INSERT INTO club_retro.photos VALUES(pending.filename) ON CONFLICT DO NOTHING;
      UPDATE club_retro.pending_uploads SET completed=true WHERE id=pending.id;
      pending.completed:=true;
    END IF;
    RETURN to_jsonb(pending);
  END IF;
  RAISE EXCEPTION 'Unknown operation' USING ERRCODE='22023';
END $$;
REVOKE ALL ON FUNCTION public.catalog_mutate(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_mutate(uuid,text,jsonb) TO service_role;

CREATE FUNCTION club_retro.can_read_photo(filename text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT club_retro.is_owner(auth.uid()) OR (
    EXISTS(SELECT 1 FROM club_retro.photos p WHERE p.filename=can_read_photo.filename)
    AND (EXISTS(SELECT 1 FROM club_retro.jerseys j WHERE j.published AND j.details->'gallery' @> jsonb_build_array('/uploads/'||can_read_photo.filename))
      OR club_retro.active_banner()->>'artworkUrl'='/uploads/'||can_read_photo.filename))
$$;
REVOKE ALL ON FUNCTION club_retro.can_read_photo(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA club_retro TO anon, authenticated;
GRANT EXECUTE ON FUNCTION club_retro.can_read_photo(text) TO anon, authenticated;
CREATE POLICY catalog_images_read ON storage.objects FOR SELECT TO anon, authenticated
  USING(bucket_id='catalog-images' AND club_retro.can_read_photo(name));
-- No client INSERT/UPDATE/DELETE policies: uploads require owner-scoped signed URLs.
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='club_retro' LOOP
    EXECUTE format('ALTER TABLE club_retro.%I ENABLE ROW LEVEL SECURITY',t.tablename);
    EXECUTE format('REVOKE ALL ON club_retro.%I FROM anon,authenticated',t.tablename);
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';

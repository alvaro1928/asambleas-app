-- Código de un solo uso para votar, opcional por asamblea. Nace apagado: las asambleas existentes no cambian.
-- Repetible: se puede ejecutar más de una vez.
BEGIN;

ALTER TABLE public.asambleas ADD COLUMN IF NOT EXISTS requiere_codigo_voto boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.asambleas.requiere_codigo_voto IS 'Si es true, el votante confirma su identidad con un código enviado a su correo registrado.';

-- Acepta cualquiera de los códigos vigentes del votante (los correos pueden llegar tarde o en desorden).
-- Cada intento cuenta en todos ellos: máximo 5 por código.
CREATE OR REPLACE FUNCTION public.confirmar_codigo_voto(p_asamblea_id uuid, p_identificador text, p_codigo_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_ok boolean;
BEGIN
  WITH intento AS (
    UPDATE codigos_verificacion c
    SET intentos = c.intentos + 1,
        usado_at = CASE WHEN c.codigo_hash = p_codigo_hash THEN now() END
    WHERE c.asamblea_id = p_asamblea_id AND c.identificador = p_identificador
      AND c.usado_at IS NULL AND c.expira_at > now() AND c.intentos < 5
    RETURNING c.usado_at
  )
  SELECT bool_or(usado_at IS NOT NULL) INTO v_ok FROM intento;
  RETURN COALESCE(v_ok, false);
END;
$function$;
REVOKE ALL ON FUNCTION public.confirmar_codigo_voto(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirmar_codigo_voto(uuid, text, text) TO service_role;

COMMIT;

-- Onglet « Cash & dépôts » de Direction : accès par utilisateur.
--
-- Nouvelle sous-permission `direction.coffre` (module_key avec un point dans
-- user_module_access) : réutilise Admin › Users › Module Access, l'API
-- /api/admin/users/[id]/modules et l'audit log. Owner/admin passent toujours ;
-- un user `direction` ne voit l'onglet que s'il possède la ligne.
--
-- La contrainte passe en regex : clés simples + sous-clés pointées. L'ancienne
-- liste en dur ne tenait plus en prod (des lignes « projects » existent déjà).
ALTER TABLE user_module_access DROP CONSTRAINT IF EXISTS user_module_access_module_key_check;
ALTER TABLE user_module_access ADD CONSTRAINT user_module_access_module_key_check
  CHECK (module_key ~ '^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)?$');

-- Grands initiaux : Chris et Lyes (boss) voient l'onglet Cash & dépôts ;
-- Vincent, Guy et Greg (associés) n'ont pas la ligne.
INSERT INTO user_module_access (user_id, module_key, can_read, can_write)
SELECT u.id, 'direction.coffre', true, false
FROM users u
WHERE u.email IN ('christophe@capybaracoffeethailand.com', 'lyes@capybaracoffeethailand.com')
ON CONFLICT (user_id, module_key) DO NOTHING;

-- L'accès est désormais gouverné par user : l'onglet redevient globalement
-- visible (le masque global ne doit pas le cacher aux users autorisés).
INSERT INTO module_visibility (module_key, visible)
VALUES ('tab:direction.coffre', true)
ON CONFLICT (module_key) DO UPDATE SET visible = true, updated_at = now();

-- Dépôts : modification owner uniquement (PATCH /api/direction/deposits).
-- Le service-role utilisé par les routes API bypass RLS ; la policy garde la
-- cohérence si ces routes passent un jour sur le client authentifié.
CREATE POLICY "boss_deposits_owner_update" ON boss_deposits
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth.uid() AND u.global_role = 'owner'
    )
  );

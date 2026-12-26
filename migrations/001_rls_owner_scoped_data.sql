BEGIN;
ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chats FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chats_user_scope ON public.chats;
CREATE POLICY chats_user_scope ON public.chats FOR ALL
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS messages_user_scope ON public.messages;
CREATE POLICY messages_user_scope ON public.messages FOR ALL
  USING (EXISTS (SELECT 1 FROM public.chats c WHERE c.id = messages.chat_id AND c.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid))
  WITH CHECK (EXISTS (SELECT 1 FROM public.chats c WHERE c.id = messages.chat_id AND c.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid));
ALTER TABLE public.user_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_memories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_memories_user_scope ON public.user_memories;
CREATE POLICY user_memories_user_scope ON public.user_memories FOR ALL
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
COMMIT;

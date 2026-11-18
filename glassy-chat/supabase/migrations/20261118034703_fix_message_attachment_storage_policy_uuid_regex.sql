-- The initial attachment migration had a malformed UUIDv4 regex in the read
-- and delete policies. It omitted a UUID group, so valid crypto.randomUUID()
-- object names were rejected even though upload policy and message constraint
-- accepted them. Keep the bucket private and preserve member/uploader checks.

ALTER POLICY "Conversation members can read message attachments"
ON storage.objects
USING (
  bucket_id = 'message-attachments'
  AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1
    FROM public.conversations AS c
    WHERE c.id::text = (storage.foldername(objects.name))[1]
      AND app_private.is_conversation_member(c.id)
  )
);

ALTER POLICY "Uploaders can delete their message attachments"
ON storage.objects
USING (
  bucket_id = 'message-attachments'
  AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  AND (storage.foldername(name))[2] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1
    FROM public.conversations AS c
    WHERE c.id::text = (storage.foldername(name))[1]
      AND app_private.is_conversation_member(c.id)
  )
);

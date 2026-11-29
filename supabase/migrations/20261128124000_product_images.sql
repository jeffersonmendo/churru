-- Public product photos only; no receipts, personal data, or private attachments.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

-- Reuse active database-backed staff authorization, never editable JWT metadata.
-- Immutable object names need INSERT only. No overwrite, list, or delete access.
create policy product_images_staff_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'product-images'
  and (select api.admin_get_session()->>'role') in ('owner', 'admin')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

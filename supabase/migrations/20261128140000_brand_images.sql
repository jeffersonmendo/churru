-- Logos and other public branding images share the product-photo safety limits.
-- Private receipts and customer attachments do not belong in a public bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-images', 'brand-images', true, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

create policy brand_images_staff_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'brand-images'
  and (select api.admin_get_session()->>'role') in ('owner', 'admin')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

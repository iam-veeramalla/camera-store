-- Public camera catalog: readable by signed-out visitors, written only by admins (service_role).
create table public.products (
  id          bigint generated always as identity primary key,
  name        text not null,
  brand       text not null,
  category    text not null,
  price       numeric(10,2) not null check (price >= 0),
  rating      numeric(2,1) not null default 0 check (rating >= 0 and rating <= 5),
  image       text not null,
  description text not null,
  created_at  timestamptz not null default now()
);

create index products_category_idx on public.products (category);
create index products_brand_idx on public.products (brand);

alter table public.products enable row level security;

-- The catalog is deliberately public: anyone may read every row, nobody may write.
create policy "products_public_read" on public.products for select to anon, authenticated using (true);

grant select on public.products to anon, authenticated;

-- Seed the catalog (reference data, so it ships with the migration).
insert into public.products (name, brand, category, price, rating, image, description) values
  ('Canon EOS R6 Mark II', 'Canon', 'Mirrorless', 2499, 4.8, 'https://images.unsplash.com/photo-1502920917128-1aa500764cbd?w=800&q=80', '24.2MP full-frame mirrorless camera with up to 40fps shooting and 6K oversampled 4K video.'),
  ('Sony Alpha a7 IV', 'Sony', 'Mirrorless', 2498, 4.9, 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800&q=80', '33MP full-frame hybrid camera with real-time Eye AF and 4K 60p video.'),
  ('Nikon Z6 III', 'Nikon', 'Mirrorless', 2496, 4.7, 'https://images.unsplash.com/photo-1510127034890-ba27508e9f1c?w=800&q=80', 'Partially stacked 24.5MP sensor, 6K N-RAW video, and blazing-fast autofocus.'),
  ('Fujifilm X-T5', 'Fujifilm', 'Mirrorless', 1699, 4.8, 'https://images.unsplash.com/photo-1495707902641-75cac588d2e9?w=800&q=80', '40MP APS-C sensor with classic dials and legendary Fujifilm film simulations.'),
  ('Canon EOS 5D Mark IV', 'Canon', 'DSLR', 2299, 4.6, 'https://images.unsplash.com/photo-1519638831568-d9897f54ed69?w=800&q=80', '30.4MP full-frame DSLR workhorse trusted by professionals worldwide.'),
  ('Nikon D850', 'Nikon', 'DSLR', 2399, 4.8, 'https://images.unsplash.com/photo-1542567455-cd733f23fbb1?w=800&q=80', '45.7MP DSLR with incredible dynamic range and rugged build quality.'),
  ('Sony ZV-1 II', 'Sony', 'Compact', 899, 4.5, 'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?w=800&q=80', 'Pocket-sized vlogging camera with 18-50mm wide-angle zoom and clear built-in mic.'),
  ('Ricoh GR IIIx', 'Ricoh', 'Compact', 1049, 4.7, 'https://images.unsplash.com/photo-1452780212940-6f5c0d14d848?w=800&q=80', 'Street photography legend with a sharp 40mm-equivalent lens in your pocket.'),
  ('GoPro HERO 12 Black', 'GoPro', 'Action', 399, 4.6, 'https://images.unsplash.com/photo-1564466809058-bf4114d55352?w=800&q=80', '5.3K60 video, HyperSmooth 6.0 stabilization, and waterproof to 33ft.'),
  ('DJI Osmo Pocket 3', 'DJI', 'Action', 519, 4.8, 'https://images.unsplash.com/photo-1473968512647-3e447244af8f?w=800&q=80', '1-inch sensor pocket gimbal camera with a rotating 2-inch touchscreen.'),
  ('Leica Q3', 'Leica', 'Compact', 5995, 4.9, 'https://images.unsplash.com/photo-1471341971476-ae15ff5dd4ea?w=800&q=80', '60MP full-frame compact with a stunning Summilux 28mm f/1.7 lens.'),
  ('Panasonic Lumix S5 IIX', 'Panasonic', 'Mirrorless', 2197, 4.6, 'https://images.unsplash.com/photo-1480365501497-199581be0e66?w=800&q=80', 'Filmmaker-focused full-frame with ProRes recording and phase-detect AF.');

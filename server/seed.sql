INSERT INTO customers
  (id, name, email, delivery_country, order_currency, discount_coupons)
VALUES
  ('alex', 'Alex Morgan', 'alex@example.test', 'GB', 'GBP',
   '[{"code":"STUDIO10","expired":false,"discountPercentage":10,"category":null},
     {"code":"DESK15","expired":false,"discountPercentage":15,"category":"furniture"},
     {"code":"OLD20","expired":true,"discountPercentage":20,"category":null}]'),
  ('aoife', 'Aoife Kelly', 'aoife@example.test', 'IE', 'EUR',
   '[{"code":"TECH12","expired":false,"discountPercentage":12,"category":"electronics"},
     {"code":"STUDIO10","expired":false,"discountPercentage":10,"category":null}]')
ON CONFLICT (id) DO NOTHING;

INSERT INTO products
  (id, name, short_description, in_stock, allow_selling_when_out_of_stock, category, gbp_minor, eur_minor)
VALUES
  ('oak-tray', 'Oak desk tray', 'A solid oak catchall for pens and pocket essentials.', 8, false, 'furniture', 3250, 3900),
  ('task-lamp', 'Arc task lamp', 'An adjustable reading light with a warm dimmable LED.', 5, false, 'electronics', 6900, 7900),
  ('linen-mat', 'Linen desk mat', 'Woven flax with a natural rubber backing.', 12, false, NULL, 1875, 2250),
  ('peg-rail', 'Ash peg rail', 'Four turned pegs on an oiled ash rail.', 3, false, 'furniture', 4200, NULL),
  ('pocket-speaker', 'Pocket speaker', 'A compact wireless speaker for the worktable.', 0, true, 'electronics', 4400, 5200),
  ('bookends', 'Steel bookends', 'A folded pair in powder-coated steel.', 0, false, 'furniture', 2800, 3400)
ON CONFLICT (id) DO NOTHING;

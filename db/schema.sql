CREATE TABLE IF NOT EXISTS products (
	id SERIAL PRIMARY KEY,
	collection TEXT NOT NULL CHECK (collection IN ('shirts', 'monos')),
	name TEXT NOT NULL,
	price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
	description TEXT NOT NULL DEFAULT '',
	image TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS products_collection_idx ON products (collection, sort_order, id);

CREATE TABLE IF NOT EXISTS product_images (
	id SERIAL PRIMARY KEY,
	product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
	view TEXT NOT NULL CHECK (view IN ('back', 'side')),
	url TEXT NOT NULL,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS product_images_product_idx ON product_images (product_id, view, sort_order, id);

CREATE TABLE IF NOT EXISTS admin_users (
	id SERIAL PRIMARY KEY,
	email TEXT NOT NULL UNIQUE,
	password_hash TEXT NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_sessions (
	id SERIAL PRIMARY KEY,
	user_id INTEGER NOT NULL REFERENCES admin_users (id) ON DELETE CASCADE,
	token_hash TEXT NOT NULL UNIQUE,
	csrf_token TEXT NOT NULL,
	expires_at TIMESTAMPTZ NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS admin_sessions_expires_idx ON admin_sessions (expires_at);

CREATE TABLE IF NOT EXISTS orders (
	id SERIAL PRIMARY KEY,
	code TEXT NOT NULL UNIQUE,
	customer_name TEXT NOT NULL,
	customer_phone TEXT NOT NULL,
	customer_email TEXT NOT NULL DEFAULT '',
	delivery TEXT NOT NULL DEFAULT '',
	note TEXT NOT NULL DEFAULT '',
	status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'production', 'ready', 'delivered', 'cancelled')),
	total NUMERIC(10, 2) NOT NULL CHECK (total >= 0),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS orders_created_idx ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);

CREATE TABLE IF NOT EXISTS order_items (
	id SERIAL PRIMARY KEY,
	order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
	product_id INTEGER REFERENCES products (id) ON DELETE SET NULL,
	name TEXT NOT NULL,
	collection TEXT NOT NULL DEFAULT 'shirts',
	price NUMERIC(10, 2) NOT NULL,
	qty INTEGER NOT NULL CHECK (qty > 0)
);

CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

CREATE TABLE IF NOT EXISTS movements (
	id SERIAL PRIMARY KEY,
	order_id INTEGER REFERENCES orders (id) ON DELETE SET NULL,
	kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
	amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
	method TEXT NOT NULL DEFAULT '',
	note TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS movements_order_idx ON movements (order_id);
CREATE INDEX IF NOT EXISTS movements_created_idx ON movements (created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL DEFAULT '',
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

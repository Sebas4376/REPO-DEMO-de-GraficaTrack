# GraficaTrack

> Full-stack order management system for print shops and graphic design studios — real-time stock tracking, deposit-based order workflows, and daily cash reconciliation.

[![Live Demo](https://img.shields.io/badge/demo-live-brightgreen)](https://repo-demo-de-grafica-track.vercel.app/)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Vanilla JS](https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?logo=javascript&logoColor=black)](#)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase&logoColor=white)](#)
[![Deployed on Vercel](https://img.shields.io/badge/Deployed%20on-Vercel-black?logo=vercel)](#)

**[Live Demo →](https://repo-demo-de-grafica-track.vercel.app/)**

---

## Overview

GraficaTrack is a lightweight order-management system built for small print shops that handle two distinct workflows: general graphic printing (vinyl, sublimation, apparel) and custom competition liveries (racing cars, karts, sim-racing rigs).

It solves four operational problems that spreadsheets don't:

- **Order tracking with partial payments** — every order carries a total, a deposit, and any number of follow-up payments, with the outstanding balance always computed live, never stored as a stale number.
- **Real-time material stock** — inventory levels update atomically across devices, with automatic low-stock alerts.
- **Daily cash reconciliation** — a dedicated panel answers the question every shop owner actually asks: *"how much money really came in today, versus how much did I invoice?"*
- **Delivery-date awareness** — orders due today or within three days surface automatically in the UI, no manual checking required.

The entire frontend is vanilla HTML/CSS/JavaScript — no framework, no build step. It talks directly to a PostgreSQL database via Supabase's client library, using prepared queries exclusively.

---

## Try it Yourself

**[Live Demo →](https://repo-demo-de-grafica-track.vercel.app/)**

```
Email:    demo@graficatrack.example
Password: demo1234
```

This is a separate Supabase project seeded with fictional data only — feel free to create, edit, or delete orders while exploring.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, JavaScript (ES2020+, no framework) |
| Backend / Database | [Supabase](https://supabase.com) (PostgreSQL) |
| Auth | Supabase Auth (email/password, persistent sessions) |
| Hosting | [Vercel](https://vercel.com) (static deployment) |
| Data access | `@supabase/supabase-js` client, parameterized queries only |

---

## Key Technical Features

- **Row Level Security (RLS)** enforced on every table — the database itself rejects any request that doesn't come from an authenticated session, regardless of what the client sends.
- **Atomic stock adjustments via PostgreSQL RPC** — inventory changes go through a `SECURITY DEFINER` function (`ajustar_stock_material`) rather than a client-side read-modify-write, eliminating race conditions when two devices update stock simultaneously.
- **SQL injection prevention by construction** — all queries go through the Supabase client's parameterized query builder (`.eq()`, `.range()`, `.rpc()`); no string concatenation ever touches a query.
- **Soft delete for financial integrity** — customers and orders are never physically deleted. Deletion sets an `activo = false` flag, so historical invoices and payment records remain intact even if a customer record is later removed from the UI.
- **Class Table Inheritance for order types** — a shared `pedidos` table holds common fields (customer, dates, totals, status); category-specific attributes (fabric/material for print jobs, vehicle/livery details for competition jobs) live in separate 1:1 extension tables (`pedidos_grafica`, `pedidos_competicion`), avoiding a wide table full of nullable columns.
- **Computed balances, not stored ones** — outstanding balance is calculated in a SQL view (`v_pedidos_completos`) at query time, so it's never possible for the stored balance to drift out of sync with actual payment records.

---

## Architecture & Database Schema

```mermaid
erDiagram
    CLIENTES ||--o{ PEDIDOS : places
    PEDIDOS ||--o| PEDIDOS_GRAFICA : "extends (if print job)"
    PEDIDOS ||--o| PEDIDOS_COMPETICION : "extends (if competition job)"
    PEDIDOS ||--o{ COBROS : receives
    PEDIDOS ||--o{ PEDIDO_ITEMS : consumes
    PEDIDO_ITEMS }o--|| MATERIALES : "drawn from"

    CLIENTES {
        uuid id PK
        text nombre
        text telefono
        boolean activo
    }
    PEDIDOS {
        uuid id PK
        uuid cliente_id FK
        enum categoria
        enum estado
        date fecha_entrega
        numeric total
        numeric senia
        boolean activo
    }
    PEDIDOS_GRAFICA {
        uuid pedido_id PK_FK
        text tipo_trabajo
        text material
        text medidas
    }
    PEDIDOS_COMPETICION {
        uuid pedido_id PK_FK
        text tipo_vehiculo
        text subcategoria
        text numero_auto
    }
    COBROS {
        uuid id PK
        uuid pedido_id FK
        numeric monto
        date fecha
    }
    MATERIALES {
        uuid id PK
        text nombre
        numeric stock_actual
        numeric stock_minimo
    }
    PEDIDO_ITEMS {
        uuid id PK
        uuid pedido_id FK
        uuid material_id FK
        numeric cantidad_usada
    }
```

> Table and column names are in Spanish, matching the original application code (`app.js`) exactly — this demo's SQL is not a translated approximation, it's the real schema with fictional data.

**Design decisions worth noting:**

- `cliente_id` uses `ON DELETE RESTRICT` — the database physically refuses to delete a customer with existing orders, as a safety net behind the application-level soft delete.
- `cobros` uses `ON DELETE RESTRICT` against `pedidos` — a payment is a financial fact; it cannot be cascaded away.
- A dedicated view (`v_pedidos_completos`) denormalizes the join across customers, both order-type extensions, and aggregated payments into a single paginated read — the frontend never assembles this join client-side.
- `pedidos_competicion.subcategoria` splits real vehicles from sim-racing rigs without touching the core `categoria` enum — a nullable-free migration pattern that required no backfill logic beyond a single `UPDATE`.

---

## How to Run Locally

### Prerequisites
- A free [Supabase](https://supabase.com) account
- VS Code with the **Live Server** extension (or any static file server)

### 1. Clone the repository

```bash
git clone https://github.com/YOUR_USERNAME/graficatrack-demo.git
cd graficatrack-demo
```

### 2. Create your Supabase project

- Go to [supabase.com/dashboard](https://supabase.com/dashboard) → **New Project**
- Once created, go to **SQL Editor** and run the scripts in order:
  1. `sql/01_schema.sql` — creates all tables, views, and RPC functions
  2. `sql/02_rls_policies.sql` — enables Row Level Security
  3. `sql/03_seed_data.sql` — populates fictional demo data (safe to run, no real data)

### 3. Configure environment variables

```bash
cp config.example.js config.js
```

Open `config.js` and fill in your Supabase project's credentials (found in **Settings → API**):

```js
window.APP_CONFIG = {
  supabaseUrl:     'https://YOUR_PROJECT_ID.supabase.co',
  supabaseAnonKey: 'YOUR_ANON_PUBLIC_KEY',
};
```

> `config.js` is git-ignored — it will never be committed, even accidentally.

### 4. Create a demo user

In Supabase: **Authentication → Users → Add User** — create any email/password to log into the demo.

### 5. Run it

Open `index.html` with Live Server (or any static server). No build step, no `npm install`.

---

## Project Structure

```
graficatrack-demo/
├── index.html              # App shell
├── style.css                # All styling (CSS custom properties, no preprocessor)
├── app.js                   # Application logic + Supabase client calls
├── config.example.js        # Template for local credentials (safe to commit)
├── config.js                # Your local credentials (git-ignored)
├── .gitignore
├── .env.example
└── sql/
    ├── 01_schema.sql         # Tables, views, RPC functions
    ├── 02_rls_policies.sql   # Row Level Security policies
    └── 03_seed_data.sql      # Fictional demo data
```

---

## License

MIT — see [LICENSE](LICENSE) for details. This is a portfolio demonstration repository; the production system it's based on runs on private infrastructure with real customer data.

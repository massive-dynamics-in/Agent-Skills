# Layout, connection and models

A framework skill decides the folders. Use the layout below only when none applies, and never create both `repositories/` and `methods/`.

| With | Connection | Schemas | Queries |
|---|---|---|---|
| this skill alone | `src/config/db.ts` | `src/models/` | `src/repositories/` |
| `nodejs-express` conventions | `src/config/db.ts` | `src/models/` | `src/models/`, called by `src/methods/` |
| `nodejs-nestjs` conventions | `MongooseModule.forRoot` | `<domain>/<name>.model.ts` | `<domain>/<name>.methods.ts` |
| `python-fastapi` conventions | `app/utils/db.py` | `app/models/` | `app/methods/` |

```
src/
├── config/db.ts       # connect and disconnect
├── models/            # one schema per file
└── repositories/      # queries live here, not in controllers
migrations/
```

## Connection

```ts
// src/config/db.ts
import mongoose from "mongoose";

export async function connectDb(uri: string): Promise<void> {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 10,
    autoIndex: process.env.NODE_ENV !== "production",
  });
}

export const disconnectDb = () => mongoose.disconnect();
```

- Connect once at startup, fail fast, close on shutdown.
- Stop query injection by validating input with a schema, so a filter only ever receives the types you expect.
- Mongoose's `sanitizeFilter` option is an extra safety net, but do not enable it with a soft delete plugin: it rewrites the plugin's `$ne` filter and every query fails with `CastError`.
- In production create indexes through migrations, not `autoIndex`.

## Ids in requests

An ObjectId is not a UUID, so validate ids with this wherever a framework example has its own id schema.

```ts
// src/schemas/id.ts
import { z } from "zod";

/** A MongoDB ObjectId in a path, query or body. */
export const idSchema = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
```

## Model

```ts
// src/models/order.ts
import { type InferSchemaType, model, Schema } from "mongoose";

const orderSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["pending", "paid", "cancelled"], default: "pending", required: true },
    totalMinor: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3 },
  },
  { timestamps: true },
);

orderSchema.index({ userId: 1, createdAt: -1 });

export type Order = InferSchemaType<typeof orderSchema>;
export const OrderModel = model("Order", orderSchema);
```

- `timestamps: true` on every model.
- Secrets use `select: false`.
- Money is an integer in minor units or `Decimal128`.
- Mongoose 9 `pre` hooks take no `next`: write `async function () {}` and throw to abort.

## Repository

```ts
// src/repositories/orders.ts
import { OrderModel } from "../models/order.js";

export function listUserOrders(userId: string, limit = 20) {
  return OrderModel.find({ userId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(limit, 100))
    .select("status totalMinor currency createdAt")
    .lean();
}

export async function markPaid(orderId: string, userId: string) {
  const result = await OrderModel.updateOne(
    { _id: orderId, userId, status: "pending" },
    { $set: { status: "paid" } },
  );
  return result.matchedCount === 1;
}
```

The owner is part of the filter, so one user cannot read or change another's data.

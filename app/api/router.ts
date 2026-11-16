import { createRouter, publicQuery } from "./middleware";
import { mailRouter } from "./mailRouter";
import { orderRouter } from "./orderRouter";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  orders: orderRouter,
  mail: mailRouter,
});

export type AppRouter = typeof appRouter;

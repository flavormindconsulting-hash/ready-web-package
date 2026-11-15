import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/checkout")({
  server: { handlers: {
    POST: async ({ request }) => {
      return Response.json({ error: "Use the secure Razorpay checkout to complete payment." }, { status: 410 });
    },
  } },
});

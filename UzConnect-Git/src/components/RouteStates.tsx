import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";

export function RouteError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-xl font-semibold">Sahifa ochilmadi</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Ma’lumotlarni yuklab bo‘lmadi. Birozdan so‘ng qayta urinib ko‘ring.
      </p>
      <Button
        className="mt-6"
        onClick={() => {
          void router.invalidate();
          reset();
        }}
      >
        Qayta urinish
      </Button>
    </div>
  );
}

export function RouteNotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-xl font-semibold">Topilmadi</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Bunday sahifa yo‘q yoki uni ko‘rishga ruxsatingiz yo‘q.
      </p>
      <Button asChild className="mt-6">
        <Link to="/dashboard">Repozitoriylarimga qaytish</Link>
      </Button>
    </div>
  );
}

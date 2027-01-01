import { format } from "date-fns";
import { uz } from "date-fns/locale";

export function formatDate(iso: string): string {
  return format(new Date(iso), "d MMM yyyy, HH:mm", { locale: uz });
}

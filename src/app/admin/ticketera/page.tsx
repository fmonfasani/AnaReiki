import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isOwner } from "@/lib/auth/roles";
import TicketeraClient from "@/components/admin/ticketera/TicketeraClient";

export const metadata = { title: "Ticketera | Admin" };

export default async function TicketeraPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // El layout ya exige admin; la ticketera es solo para owners.
  if (!(await isOwner(user, supabase))) redirect("/admin");

  return <TicketeraClient />;
}

import { useQuery } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { Loader2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useParams } from "@/lib/router-compat";
import type { GatewayItem } from "@/lib/gateway/items";
import GatewayGate from "./GatewayGate";

const StudentFeatureGate = ({ item, Page }: { item: GatewayItem; Page: ComponentType }) => {
  const { classId } = useParams<{ classId?: string }>();
  const owner = useQuery({
    queryKey: ["gateway-class-owner", classId ?? ""],
    enabled: Boolean(classId),
    queryFn: async () => {
      const { data, error } = await supabase.from("classes").select("owner_id").eq("id", classId ?? "").maybeSingle();
      if (error) throw error;
      return data?.owner_id ?? null;
    },
    staleTime: 60_000,
  });

  // Decide once, before the page mounts: rendering the page while the owner
  // is unknown and then swapping it for the gate's spinner remounted it.
  if (classId && owner.isLoading) {
    return (
      <div className="grid min-h-[40vh] place-items-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <GatewayGate ownerId={owner.data} item={item}>
      <Page />
    </GatewayGate>
  );
};

export default StudentFeatureGate;
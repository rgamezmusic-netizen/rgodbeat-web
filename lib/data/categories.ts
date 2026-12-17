import { createAdminClient } from "@/lib/supabase/admin";

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

/**
 * Fetch all categories from Supabase (stateless public read, safe inside unstable_cache)
 */
export async function getCategories(): Promise<CategoryItem[]> {
  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, slug, description")
      .order("name", { ascending: true });

    if (error) {
      console.error("[Categories] Error fetching categories:", error.message);
      throw new Error(`Failed to load categories: ${error.message}`);
    }

    return (data as CategoryItem[]) || [];
  } catch (err: unknown) {
    console.error("[Categories] Unexpected error:", err instanceof Error ? err.message : err);
    throw err;
  }
}

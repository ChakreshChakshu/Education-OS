import { notFound } from "next/navigation";
import { ApiClient } from "@/lib/api";
import StorefrontClient from "./StorefrontClient";

export default async function OrgStorefrontPage({ params }) {
  const { slug } = await params;

  // 1. Fetch tenant public profile from API
  const storefrontRes = await ApiClient.getStorefront(slug);
  if (!storefrontRes.success) {
    notFound();
  }
  const tenant = storefrontRes.tenant;

  // 2. Fetch tenant public courses
  const coursesRes = await ApiClient.getStorefrontCourses(slug);
  const courses = coursesRes.success ? coursesRes.courses : [];

  return (
    <StorefrontClient tenant={tenant} initialCourses={courses} />
  );
}

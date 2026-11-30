import { notFound } from "next/navigation";
import { ApiClient } from "@/lib/api";
import CourseDetailClient from "./CourseDetailClient";

export async function generateMetadata({ params }) {
  const { slug, courseId } = await params;
  const courseRes = await ApiClient.getStorefrontCourse(slug, courseId);
  if (!courseRes.success) {
    return { title: "Course Not Found" };
  }
  const title = courseRes.course.title;
  return {
    title: `${title} | Course Syllabus`,
    description: `Enroll in ${title}. Comprehensive self-paced syllabus with video lectures, exercises, and official certificate.`
  };
}

export default async function CourseDetailPage({ params }) {
  const { slug, courseId } = await params;

  // 1. Fetch tenant branding
  const storefrontRes = await ApiClient.getStorefront(slug);
  if (!storefrontRes.success) {
    notFound();
  }
  const tenant = storefrontRes.tenant;

  // 2. Fetch course syllabus
  const courseRes = await ApiClient.getStorefrontCourse(slug, courseId);
  if (!courseRes.success || !courseRes.course) notFound();

  return <CourseDetailClient course={courseRes.course} tenant={tenant} />;
}

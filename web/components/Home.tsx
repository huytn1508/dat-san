"use client";
import dynamic from "next/dynamic";
import type { Venue } from "@/lib/api";
import { CourtSkeleton } from "./CourtSkeleton";

// Lịch phụ thuộc giờ hiện tại và phiên đăng nhập, nên chỉ dựng ở trình duyệt.
const Booker = dynamic(() => import("./Booker"), { ssr: false, loading: () => <CourtSkeleton /> });

export const Home = ({ venues }: { venues: Venue[] | null }) => <Booker initial={venues} />;

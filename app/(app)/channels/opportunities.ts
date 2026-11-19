"use server";
import { generateChannelPlan } from "@/lib/channel-plans";
export async function generateChannelOpportunities(fd:FormData) {return generateChannelPlan(fd);}

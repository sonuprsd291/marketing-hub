"use client";
import Image from "next/image";
import {useState} from "react";
export function SocialProfileAvatar({src,name}:{src:string|null;name:string}){const [failed,setFailed]=useState(false);return <span className="social-profile-avatar">{src&&!failed?<Image src={src} alt={`${name} profile`} width={64} height={64} unoptimized onError={()=>setFailed(true)}/>:<span>{name.slice(0,2).toUpperCase()}</span>}</span>;}

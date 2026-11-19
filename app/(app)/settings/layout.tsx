import {requireUser} from "@/lib/auth";
import {hasPermission} from "@/lib/permissions";
import {SettingsNavigation} from "@/components/settings-navigation";
export default async function SettingsLayout({children}:{children:React.ReactNode}){const user=await requireUser();return <div className="settings-workspace"><SettingsNavigation manager={hasPermission(user.role,"manage_settings")}/><div className="settings-content">{children}</div></div>;}

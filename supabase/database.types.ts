
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "busy_blocks": {
                  Row: {
                    "end_at": string,"external_id": string | null,"id": string,"is_private": boolean,"source": string,"start_at": string,"title": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "end_at": string,"external_id"?: string | null,"id"?: string,"is_private"?: boolean,"source": string,"start_at": string,"title"?: string | null,"user_id": string
                  }
                  Update: {
                    "end_at"?: string,"external_id"?: string | null,"id"?: string,"is_private"?: boolean,"source"?: string,"start_at"?: string,"title"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "busy_blocks_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"circle_members": {
                  Row: {
                    "circle_id": string,"detail_level": string,"joined_at": string,"muted": boolean,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "circle_id": string,"detail_level"?: string,"joined_at"?: string,"muted"?: boolean,"user_id": string
                  }
                  Update: {
                    "circle_id"?: string,"detail_level"?: string,"joined_at"?: string,"muted"?: boolean,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "circle_members_circle_id_fkey"
      columns: ["circle_id"]
isOneToOne: false
      referencedRelation: "circles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "circle_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"circles": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"template": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"template"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"template"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "circles_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_responses": {
                  Row: {
                    "event_id": string,"response": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"response": string,"user_id": string
                  }
                  Update: {
                    "event_id"?: string,"response"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_responses_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_responses_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "circle_id": string,"created_at": string,"created_by": string | null,"end_at": string,"id": string,"location_text": string | null,"note": string | null,"start_at": string,"status": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "circle_id": string,"created_at"?: string,"created_by"?: string | null,"end_at": string,"id"?: string,"location_text"?: string | null,"note"?: string | null,"start_at": string,"status"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "circle_id"?: string,"created_at"?: string,"created_by"?: string | null,"end_at"?: string,"id"?: string,"location_text"?: string | null,"note"?: string | null,"start_at"?: string,"status"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_circle_id_fkey"
      columns: ["circle_id"]
isOneToOne: false
      referencedRelation: "circles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"invites": {
                  Row: {
                    "circle_id": string,"created_by": string,"expires_at": string,"id": string,"revoked_at": string | null,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "circle_id": string,"created_by": string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"token": string
                  }
                  Update: {
                    "circle_id"?: string,"created_by"?: string,"expires_at"?: string,"id"?: string,"revoked_at"?: string | null,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invites_circle_id_fkey"
      columns: ["circle_id"]
isOneToOne: false
      referencedRelation: "circles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"join_requests": {
                  Row: {
                    "circle_id": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"id": string,"invite_id": string | null,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "circle_id": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"invite_id"?: string | null,"status"?: string,"user_id": string
                  }
                  Update: {
                    "circle_id"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"invite_id"?: string | null,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "join_requests_circle_id_fkey"
      columns: ["circle_id"]
isOneToOne: false
      referencedRelation: "circles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "join_requests_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "join_requests_invite_id_fkey"
      columns: ["invite_id"]
isOneToOne: false
      referencedRelation: "invites"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "join_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"manual_rules": {
                  Row: {
                    "end_minute": number,"id": string,"is_private": boolean,"label": string | null,"start_minute": number,"user_id": string,"valid_from": string | null,"valid_until": string | null,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "end_minute": number,"id"?: string,"is_private"?: boolean,"label"?: string | null,"start_minute": number,"user_id": string,"valid_from"?: string | null,"valid_until"?: string | null,"weekdays": (number)[]
                  }
                  Update: {
                    "end_minute"?: number,"id"?: string,"is_private"?: boolean,"label"?: string | null,"start_minute"?: number,"user_id"?: string,"valid_from"?: string | null,"valid_until"?: string | null,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "manual_rules_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"private_overrides": {
                  Row: {
                    "external_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "external_id": string,"user_id": string
                  }
                  Update: {
                    "external_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "private_overrides_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "available_end_minute": number,"available_start_minute": number,"created_at": string,"display_name": string,"id": string,"last_edited_at": string | null,"last_sync_at": string | null,"photo_url": string | null,"sync_enabled": boolean,"time_zone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "available_end_minute"?: number,"available_start_minute"?: number,"created_at"?: string,"display_name"?: string,"id": string,"last_edited_at"?: string | null,"last_sync_at"?: string | null,"photo_url"?: string | null,"sync_enabled"?: boolean,"time_zone"?: string
                  }
                  Update: {
                    "available_end_minute"?: number,"available_start_minute"?: number,"created_at"?: string,"display_name"?: string,"id"?: string,"last_edited_at"?: string | null,"last_sync_at"?: string | null,"photo_url"?: string | null,"sync_enabled"?: boolean,"time_zone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"share_links": {
                  Row: {
                    "created_at": string,"id": string,"revoked_at": string | null,"token": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"revoked_at"?: string | null,"token": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"revoked_at"?: string | null,"token"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "share_links_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "approve_join":
{ Args: { "p_request": string }; Returns: undefined
                           },
"can_view_profile":
{ Args: { "p_user": string }; Returns: boolean
                           },
"cancel_event":
{ Args: { "p_event": string }; Returns: undefined
                           },
"create_circle":
{ Args: { "p_name": string,"p_template"?: string }; Returns: string
                           },
"create_event":
{ Args: { "p_circle": string,"p_end": string,"p_location"?: string,"p_note"?: string,"p_start": string,"p_title": string }; Returns: string
                           },
"create_invite":
{ Args: { "p_circle": string }; Returns: string
                           },
"create_share_link":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"decline_join":
{ Args: { "p_request": string }; Returns: undefined
                           },
"disable_device_sync":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"is_circle_member":
{ Args: { "p_circle": string }; Returns: boolean
                           },
"remove_member":
{ Args: { "p_circle": string,"p_user": string }; Returns: undefined
                           },
"replace_device_blocks":
{ Args: { "p_blocks": Json,"p_window_end": string,"p_window_start": string }; Returns: undefined
                           },
"request_join":
{ Args: { "p_token": string }; Returns: string
                           },
"respond_to_event":
{ Args: { "p_event": string,"p_response": string }; Returns: undefined
                           },
"revoke_invite":
{ Args: { "p_invite": string }; Returns: undefined
                           },
"revoke_share_link":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"set_event_private":
{ Args: { "p_external_id": string,"p_private": boolean }; Returns: undefined
                           },
"update_event":
{ Args: { "p_end": string,"p_event": string,"p_location": string,"p_note": string,"p_start": string,"p_title": string }; Returns: undefined
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const

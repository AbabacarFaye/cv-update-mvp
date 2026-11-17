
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
            "analyses": {
                  Row: {
                    "created_at": string,"criteria": NonNullable<Json>,"document_id": string,"findings": NonNullable<Json>,"id": string,"input_version_id": string,"job_id": string,"limitations": (string)[],"method_version": string,"owner_id": string,"score": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"criteria": NonNullable<Json>,"document_id": string,"findings": NonNullable<Json>,"id"?: string,"input_version_id": string,"job_id": string,"limitations": (string)[],"method_version": string,"owner_id": string,"score": number
                  }
                  Update: {
                    "created_at"?: string,"criteria"?: NonNullable<Json>,"document_id"?: string,"findings"?: NonNullable<Json>,"id"?: string,"input_version_id"?: string,"job_id"?: string,"limitations"?: (string)[],"method_version"?: string,"owner_id"?: string,"score"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "analyses_owner_id_document_id_input_version_id_fkey"
      columns: ["owner_id","document_id","input_version_id"]
isOneToOne: false
      referencedRelation: "versions"
      referencedColumns: ["owner_id","document_id","id"]
    },{
      foreignKeyName: "analyses_owner_id_document_id_job_id_fkey"
      columns: ["owner_id","document_id","job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["owner_id","document_id","id"]
    }
                  ]
                },"credit_allocations": {
                  Row: {
                    "lot_id": string,"quantity": number,"reservation_id": string,"wallet_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "lot_id": string,"quantity": number,"reservation_id": string,"wallet_id": string
                  }
                  Update: {
                    "lot_id"?: string,"quantity"?: number,"reservation_id"?: string,"wallet_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_allocations_wallet_id_lot_id_fkey"
      columns: ["wallet_id","lot_id"]
isOneToOne: false
      referencedRelation: "credit_lots"
      referencedColumns: ["wallet_id","id"]
    },{
      foreignKeyName: "credit_allocations_wallet_id_reservation_id_fkey"
      columns: ["wallet_id","reservation_id"]
isOneToOne: false
      referencedRelation: "credit_reservations"
      referencedColumns: ["wallet_id","id"]
    }
                  ]
                },"credit_lots": {
                  Row: {
                    "consumption_class": string,"created_at": string,"id": string,"initial_quantity": number,"origin": string,"wallet_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "consumption_class": string,"created_at"?: string,"id"?: string,"initial_quantity": number,"origin": string,"wallet_id": string
                  }
                  Update: {
                    "consumption_class"?: string,"created_at"?: string,"id"?: string,"initial_quantity"?: number,"origin"?: string,"wallet_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_lots_wallet_id_fkey"
      columns: ["wallet_id"]
isOneToOne: false
      referencedRelation: "wallets"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_movements": {
                  Row: {
                    "created_at": string,"delta": number,"id": string,"job_id": string | null,"kind": string,"lot_id": string,"operation_key": string,"reason_code": string,"wallet_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"delta": number,"id"?: string,"job_id"?: string | null,"kind": string,"lot_id": string,"operation_key": string,"reason_code": string,"wallet_id": string
                  }
                  Update: {
                    "created_at"?: string,"delta"?: number,"id"?: string,"job_id"?: string | null,"kind"?: string,"lot_id"?: string,"operation_key"?: string,"reason_code"?: string,"wallet_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_movements_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_movements_wallet_id_lot_id_fkey"
      columns: ["wallet_id","lot_id"]
isOneToOne: false
      referencedRelation: "credit_lots"
      referencedColumns: ["wallet_id","id"]
    }
                  ]
                },"credit_reservations": {
                  Row: {
                    "created_at": string,"id": string,"job_id": string | null,"operation_key": string,"quantity": number,"resolved_at": string | null,"state": string,"wallet_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"job_id"?: string | null,"operation_key": string,"quantity": number,"resolved_at"?: string | null,"state"?: string,"wallet_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"job_id"?: string | null,"operation_key"?: string,"quantity"?: number,"resolved_at"?: string | null,"state"?: string,"wallet_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_reservations_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_reservations_wallet_id_fkey"
      columns: ["wallet_id"]
isOneToOne: false
      referencedRelation: "wallets"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "created_at": string,"deletion_requested_at": string | null,"id": string,"name": string,"owner_id": string,"state": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deletion_requested_at"?: string | null,"id"?: string,"name": string,"owner_id": string,"state"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deletion_requested_at"?: string | null,"id"?: string,"name"?: string,"owner_id"?: string,"state"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"drafts": {
                  Row: {
                    "base_version_id": string | null,"content": NonNullable<Json>,"created_at": string,"document_id": string,"id": string,"owner_id": string,"revision": number,"settings": NonNullable<Json>,"template_revision_id": string | null,"updated_at": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base_version_id"?: string | null,"content": NonNullable<Json>,"created_at"?: string,"document_id": string,"id"?: string,"owner_id": string,"revision"?: number,"settings": NonNullable<Json>,"template_revision_id"?: string | null,"updated_at"?: string,"variant_id": string
                  }
                  Update: {
                    "base_version_id"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"document_id"?: string,"id"?: string,"owner_id"?: string,"revision"?: number,"settings"?: NonNullable<Json>,"template_revision_id"?: string | null,"updated_at"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "drafts_owner_id_document_id_base_version_id_fkey"
      columns: ["owner_id","document_id","base_version_id"]
isOneToOne: false
      referencedRelation: "versions"
      referencedColumns: ["owner_id","document_id","id"]
    },{
      foreignKeyName: "drafts_owner_id_document_id_variant_id_fkey"
      columns: ["owner_id","document_id","variant_id"]
isOneToOne: false
      referencedRelation: "variants"
      referencedColumns: ["owner_id","document_id","id"]
    },{
      foreignKeyName: "drafts_template_revision_id_fkey"
      columns: ["template_revision_id"]
isOneToOne: false
      referencedRelation: "template_revisions"
      referencedColumns: ["id"]
    }
                  ]
                },"foundation_allowed_users": {
                  Row: {
                    "user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "user_id": string
                  }
                  Update: {
                    "user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"foundation_jobs": {
                  Row: {
                    "attempt_count": number,"completed_at": string | null,"created_at": string,"error_code": string | null,"id": string,"lease_token": string | null,"lease_until": string | null,"object_key": string | null,"owner_id": string,"request_key": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_count"?: number,"completed_at"?: string | null,"created_at"?: string,"error_code"?: string | null,"id"?: string,"lease_token"?: string | null,"lease_until"?: string | null,"object_key"?: string | null,"owner_id": string,"request_key": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "attempt_count"?: number,"completed_at"?: string | null,"created_at"?: string,"error_code"?: string | null,"id"?: string,"lease_token"?: string | null,"lease_until"?: string | null,"object_key"?: string | null,"owner_id"?: string,"request_key"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"job_results": {
                  Row: {
                    "analysis_id": string,"job_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "analysis_id": string,"job_id": string
                  }
                  Update: {
                    "analysis_id"?: string,"job_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_results_job_id_analysis_id_fkey"
      columns: ["job_id","analysis_id"]
isOneToOne: false
      referencedRelation: "analyses"
      referencedColumns: ["job_id","id"]
    },{
      foreignKeyName: "job_results_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"jobs": {
                  Row: {
                    "attempt_count": number,"completed_at": string | null,"created_at": string,"deadline_at": string,"document_id": string,"error_code": string | null,"id": string,"input_version_id": string | null,"lease_token": string | null,"lease_until": string | null,"owner_id": string,"request_fingerprint": string,"request_key": string,"service_revision_id": string,"status": string,"variant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_count"?: number,"completed_at"?: string | null,"created_at"?: string,"deadline_at": string,"document_id": string,"error_code"?: string | null,"id"?: string,"input_version_id"?: string | null,"lease_token"?: string | null,"lease_until"?: string | null,"owner_id": string,"request_fingerprint": string,"request_key": string,"service_revision_id": string,"status"?: string,"variant_id"?: string | null
                  }
                  Update: {
                    "attempt_count"?: number,"completed_at"?: string | null,"created_at"?: string,"deadline_at"?: string,"document_id"?: string,"error_code"?: string | null,"id"?: string,"input_version_id"?: string | null,"lease_token"?: string | null,"lease_until"?: string | null,"owner_id"?: string,"request_fingerprint"?: string,"request_key"?: string,"service_revision_id"?: string,"status"?: string,"variant_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jobs_owner_id_document_id_fkey"
      columns: ["owner_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["owner_id","id"]
    },{
      foreignKeyName: "jobs_owner_id_document_id_input_version_id_fkey"
      columns: ["owner_id","document_id","input_version_id"]
isOneToOne: false
      referencedRelation: "versions"
      referencedColumns: ["owner_id","document_id","id"]
    },{
      foreignKeyName: "jobs_owner_id_document_id_variant_id_fkey"
      columns: ["owner_id","document_id","variant_id"]
isOneToOne: false
      referencedRelation: "variants"
      referencedColumns: ["owner_id","document_id","id"]
    },{
      foreignKeyName: "jobs_service_revision_id_fkey"
      columns: ["service_revision_id"]
isOneToOne: false
      referencedRelation: "service_revisions"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"locale": string,"state": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"locale"?: string,"state"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"locale"?: string,"state"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"service_revisions": {
                  Row: {
                    "attempt_timeout_seconds": number,"cost_credits": number,"created_at": string,"deadline_seconds": number,"id": string,"input_contract": string,"lease_seconds": number,"max_attempts": number,"number": number,"result_contract": string,"service_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_timeout_seconds": number,"cost_credits": number,"created_at"?: string,"deadline_seconds": number,"id"?: string,"input_contract": string,"lease_seconds": number,"max_attempts": number,"number": number,"result_contract": string,"service_id": string
                  }
                  Update: {
                    "attempt_timeout_seconds"?: number,"cost_credits"?: number,"created_at"?: string,"deadline_seconds"?: number,"id"?: string,"input_contract"?: string,"lease_seconds"?: number,"max_attempts"?: number,"number"?: number,"result_contract"?: string,"service_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "service_revisions_service_id_fkey"
      columns: ["service_id"]
isOneToOne: false
      referencedRelation: "services"
      referencedColumns: ["id"]
    }
                  ]
                },"services": {
                  Row: {
                    "code": string,"created_at": string,"current_revision_id": string | null,"enabled": boolean,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"current_revision_id"?: string | null,"enabled"?: boolean,"id"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"current_revision_id"?: string | null,"enabled"?: boolean,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "services_id_current_revision_id_fkey"
      columns: ["id","current_revision_id"]
isOneToOne: false
      referencedRelation: "service_revisions"
      referencedColumns: ["service_id","id"]
    }
                  ]
                },"template_revisions": {
                  Row: {
                    "created_at": string,"default_settings": NonNullable<Json>,"id": string,"number": number,"renderer_key": string,"renderer_version": string,"settings_schema": NonNullable<Json>,"state": string,"template_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"default_settings": NonNullable<Json>,"id"?: string,"number": number,"renderer_key": string,"renderer_version": string,"settings_schema": NonNullable<Json>,"state": string,"template_id": string
                  }
                  Update: {
                    "created_at"?: string,"default_settings"?: NonNullable<Json>,"id"?: string,"number"?: number,"renderer_key"?: string,"renderer_version"?: string,"settings_schema"?: NonNullable<Json>,"state"?: string,"template_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "template_revisions_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "templates"
      referencedColumns: ["id"]
    }
                  ]
                },"templates": {
                  Row: {
                    "code": string,"created_at": string,"enabled": boolean,"id": string,"name_en": string,"name_fr": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"enabled"?: boolean,"id"?: string,"name_en": string,"name_fr": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"enabled"?: boolean,"id"?: string,"name_en"?: string,"name_fr"?: string
                  }
                  Relationships: [
                    
                  ]
                },"variants": {
                  Row: {
                    "created_at": string,"current_version_id": string | null,"document_id": string,"id": string,"kind": string,"language": string,"name": string,"owner_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"current_version_id"?: string | null,"document_id": string,"id"?: string,"kind": string,"language": string,"name": string,"owner_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"current_version_id"?: string | null,"document_id"?: string,"id"?: string,"kind"?: string,"language"?: string,"name"?: string,"owner_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "variants_owner_id_document_id_fkey"
      columns: ["owner_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["owner_id","id"]
    },{
      foreignKeyName: "variants_owner_id_document_id_id_current_version_id_fkey"
      columns: ["owner_id","document_id","id","current_version_id"]
isOneToOne: false
      referencedRelation: "versions"
      referencedColumns: ["owner_id","document_id","variant_id","id"]
    }
                  ]
                },"versions": {
                  Row: {
                    "content": NonNullable<Json>,"created_at": string,"document_id": string,"id": string,"number": number,"origin": string,"owner_id": string,"settings": NonNullable<Json>,"source_version_id": string | null,"template_revision_id": string,"variant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content": NonNullable<Json>,"created_at"?: string,"document_id": string,"id"?: string,"number": number,"origin": string,"owner_id": string,"settings": NonNullable<Json>,"source_version_id"?: string | null,"template_revision_id": string,"variant_id": string
                  }
                  Update: {
                    "content"?: NonNullable<Json>,"created_at"?: string,"document_id"?: string,"id"?: string,"number"?: number,"origin"?: string,"owner_id"?: string,"settings"?: NonNullable<Json>,"source_version_id"?: string | null,"template_revision_id"?: string,"variant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "versions_owner_id_document_id_source_version_id_fkey"
      columns: ["owner_id","document_id","source_version_id"]
isOneToOne: false
      referencedRelation: "versions"
      referencedColumns: ["owner_id","document_id","id"]
    },{
      foreignKeyName: "versions_owner_id_document_id_variant_id_fkey"
      columns: ["owner_id","document_id","variant_id"]
isOneToOne: false
      referencedRelation: "variants"
      referencedColumns: ["owner_id","document_id","id"]
    },{
      foreignKeyName: "versions_template_revision_id_fkey"
      columns: ["template_revision_id"]
isOneToOne: false
      referencedRelation: "template_revisions"
      referencedColumns: ["id"]
    }
                  ]
                },"wallets": {
                  Row: {
                    "created_at": string,"id": string,"state": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"state"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"state"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "create_document":
{ Args: { "p_key": string,"p_language": string,"p_name": string }; Returns: Json
                           },
"ensure_account":
{ Args: { "p_key": string,"p_locale": string }; Returns: Json
                           },
"foundation_create_job":
{ Args: { "p_request_key": string }; Returns: {
              "created": boolean,"id": string,"status": string
            }[]
                           },
"foundation_is_allowed":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"publish_draft":
{ Args: { "p_current": string,"p_key": string,"p_revision": number,"p_variant": string }; Returns: Json
                           },
"read_job":
{ Args: { "p_job": string }; Returns: Json
                           },
"save_draft":
{ Args: { "p_content": Json,"p_key": string,"p_revision": number,"p_settings": Json,"p_template": string,"p_variant": string }; Returns: Json
                           },
"start_job":
{ Args: { "p_cost": number,"p_key": string,"p_service": string,"p_service_revision": string,"p_version": string }; Returns: Json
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

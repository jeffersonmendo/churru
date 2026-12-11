export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  api: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      admin_can_receive_updates: {
        Args: { p_topic: string };
        Returns: boolean;
      };
      admin_find_customer: { Args: { p_phone: string }; Returns: Json };
      admin_save_customer: {
        Args: {
          p_key: string;
          p_customer: string;
          p_name: string;
          p_blocked: boolean;
        };
        Returns: Json;
      };
      admin_get_service: {
        Args: { [_ in never]: never };
        Returns: Json;
      };
      admin_accept_manual_cash: {
        Args: { p_key: string; p_order: string; p_reason?: string };
        Returns: Json;
      };
      admin_adjust_inventory: {
        Args: {
          p_delta: number;
          p_key: string;
          p_kind: string;
          p_product: string;
          p_reason?: string;
          p_unit_cost_cents?: number;
        };
        Returns: Json;
      };
      admin_advance_order: {
        Args: { p_key: string; p_order: string; p_target: string };
        Returns: Json;
      };
      admin_cancel_order: {
        Args: {
          p_cause?: string;
          p_key: string;
          p_no_show?: boolean;
          p_order: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      admin_complete_batch: {
        Args: { p_batch: string; p_key: string };
        Returns: Json;
      };
      admin_configure_business: {
        Args: { p_key: string; p_patch: Json; p_reason?: string };
        Returns: Json;
      };
      admin_configure_payment: {
        Args: {
          p_enabled: boolean;
          p_identifier: string;
          p_instructions: string;
          p_key: string;
          p_method: string;
          p_reason?: string;
          p_recipient: string;
        };
        Returns: Json;
      };
      admin_create_manual_order: {
        Args: {
          p_customer_name?: string;
          p_items: Json;
          p_key: string;
          p_payment_method: string;
          p_phone: string;
          p_quote_fingerprint: string;
          p_tracking_token: string;
        };
        Returns: Json;
      };
      admin_extend_reservation: {
        Args: {
          p_key: string;
          p_minutes: number;
          p_order: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      admin_get_configuration: { Args: never; Returns: Json };
      admin_get_customer: { Args: { p_customer: string }; Returns: Json };
      admin_get_dashboard: { Args: never; Returns: Json };
      admin_get_inventory: {
        Args: { p_limit?: number; p_product?: string };
        Returns: Json;
      };
      admin_get_kitchen: { Args: never; Returns: Json };
      admin_get_order: { Args: { p_order: string }; Returns: Json };
      admin_get_pickups: { Args: never; Returns: Json };
      admin_get_reports: {
        Args: { p_from: string; p_until: string };
        Returns: Json;
      };
      admin_get_session: { Args: never; Returns: Json };
      admin_list_customers: {
        Args: { p_limit?: number; p_offset?: number; p_search?: string };
        Returns: Json;
      };
      admin_list_orders: {
        Args: {
          p_from?: string;
          p_limit?: number;
          p_offset?: number;
          p_search?: string;
          p_status?: string;
          p_until?: string;
        };
        Returns: Json;
      };
      admin_list_records: {
        Args: { p_limit?: number; p_module: string; p_offset?: number };
        Returns: Json;
      };
      admin_plan_production: {
        Args: {
          p_date: string;
          p_key: string;
          p_note?: string;
          p_product: string;
          p_quantity: number;
        };
        Returns: Json;
      };
      admin_record_expense: {
        Args: {
          p_amount_cents: number;
          p_category: string;
          p_date: string;
          p_description: string;
          p_key: string;
          p_receipt_path?: string;
        };
        Returns: Json;
      };
      admin_record_payment: {
        Args: {
          p_acknowledge_duplicates?: boolean;
          p_amount_cents: number;
          p_bank_date?: string;
          p_bank_reference?: string;
          p_declaration?: string;
          p_key: string;
          p_order: string;
          p_payer_name?: string;
        };
        Returns: Json;
      };
      admin_record_production: {
        Args: {
          p_key: string;
          p_plan?: string;
          p_product: string;
          p_quantity: number;
          p_unit_cost_cents: number;
        };
        Returns: Json;
      };
      admin_record_purchase: {
        Args: {
          p_date: string;
          p_items: Json;
          p_key: string;
          p_receipt_path?: string;
          p_reference?: string;
          p_supplier: string;
        };
        Returns: Json;
      };
      admin_record_refund: {
        Args: {
          p_amount_cents: number;
          p_key: string;
          p_order: string;
          p_policy_exception?: boolean;
          p_reason?: string;
          p_reference?: string;
        };
        Returns: Json;
      };
      admin_record_zelle_declaration: {
        Args: {
          p_amount_cents: number;
          p_key: string;
          p_order: string;
          p_payer_name: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      admin_report_issue: {
        Args: {
          p_internal_note?: string;
          p_key: string;
          p_kind: string;
          p_order: string;
          p_public_message?: string;
          p_received_cents?: number;
        };
        Returns: Json;
      };
      admin_resolve_issue: {
        Args: { p_issue: string; p_key: string; p_resolution?: string };
        Returns: Json;
      };
      admin_resolve_notification: {
        Args: {
          p_action: string;
          p_key: string;
          p_notification: string;
          p_provider_message_id?: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      admin_resolve_payment_review: {
        Args: {
          p_action: string;
          p_cause?: string;
          p_key: string;
          p_order: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      admin_revoke_tracking: {
        Args: { p_key: string; p_order: string; p_reason?: string };
        Returns: Json;
      };
      admin_save_category: {
        Args: {
          p_id: string;
          p_key: string;
          p_name: string;
          p_slug: string;
          p_sort_order?: number;
        };
        Returns: Json;
      };
      admin_save_combo: {
        Args: {
          p_consumables?: Json;
          p_data: Json;
          p_groups: Json;
          p_id: string;
          p_key: string;
        };
        Returns: Json;
      };
      admin_save_product: {
        Args: { p_data: Json; p_id: string; p_key: string };
        Returns: Json;
      };
      admin_save_supplier: {
        Args: {
          p_active?: boolean;
          p_contact: Json;
          p_id: string;
          p_key: string;
          p_name: string;
        };
        Returns: Json;
      };
      admin_set_eta: {
        Args: {
          p_key: string;
          p_order: string;
          p_ready_at: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      admin_set_hours: {
        Args: {
          p_exceptions: Json;
          p_hours: Json;
          p_key: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      admin_set_message_template: {
        Args: {
          p_body: string;
          p_enabled?: boolean;
          p_event_type: string;
          p_key: string;
        };
        Returns: Json;
      };
      admin_start_batch: {
        Args: { p_basket: number; p_items: Json; p_key: string };
        Returns: Json;
      };
      bot_arrive: {
        Args: {
          p_key: string;
          p_order: string;
          p_phone: string;
          p_vehicle: string;
        };
        Returns: Json;
      };
      bot_change_payment_method: {
        Args: {
          p_key: string;
          p_method: string;
          p_order: string;
          p_phone: string;
        };
        Returns: Json;
      };
      bot_checkout_cart: {
        Args: { p_key: string; p_phone: string; p_cart_token: string; p_items: Json; p_quote_fingerprint: string; p_payment_method: string; p_tracking_token: string };
        Returns: Json;
      };
      bot_claim_cart: {
        Args: { p_phone: string; p_token: string };
        Returns: Json;
      };
      bot_confirm_cash: {
        Args: { p_key: string; p_order: string; p_phone: string };
        Returns: Json;
      };
      bot_correct_payer: {
        Args: {
          p_declaration: string;
          p_key: string;
          p_name: string;
          p_phone: string;
        };
        Returns: Json;
      };
      bot_create_order: {
        Args: {
          p_items: Json;
          p_key: string;
          p_payment_method: string;
          p_phone: string;
          p_quote_fingerprint: string;
          p_source?: string;
          p_tracking_token: string;
        };
        Returns: Json;
      };
      bot_customer_context: { Args: { p_phone: string }; Returns: Json };
      bot_block_notice: {
        Args: { p_key: string; p_phone: string };
        Returns: Json;
      };
      bot_respond_issue: {
        Args: {
          p_key: string;
          p_phone: string;
          p_issue: string;
          p_response: string;
        };
        Returns: Json;
      };
      bot_rate_order: {
        Args: {
          p_key: string;
          p_phone: string;
          p_order: string;
          p_dimension: string;
          p_rating: number;
        };
        Returns: Json;
      };
      bot_declare_zelle: {
        Args: {
          p_amount_cents: number;
          p_key: string;
          p_order: string;
          p_payer_name: string;
          p_phone: string;
        };
        Returns: Json;
      };
      bot_receive_message: {
        Args: {
          p_payload?: Json;
          p_phone: string;
          p_provider_id: string;
          p_received_at: string;
        };
        Returns: Json;
      };
      bot_record_funnel_event: {
        Args: {
          p_details?: Json;
          p_key: string;
          p_kind: string;
          p_phone?: string;
          p_source: string;
        };
        Returns: Json;
      };
      bot_save_session: {
        Args: {
          p_context: Json;
          p_expected_version: number;
          p_human_requested?: boolean;
          p_phone: string;
          p_processed_message?: string;
          p_state: string;
        };
        Returns: Json;
      };
      bot_set_customer_name: {
        Args: { p_key: string; p_name: string; p_phone: string };
        Returns: Json;
      };
      create_cart: { Args: { p_items: Json; p_token: string }; Returns: Json };
      get_menu: { Args: never; Returns: Json };
      get_order_tracking: { Args: { p_token: string }; Returns: Json };
      submit_order_feedback: {
        Args: { p_token: string; p_experience: number; p_taste: number };
        Returns: Json;
      };
      quote_cart: { Args: { p_items: Json }; Returns: Json };
      worker_claim_notifications: { Args: { p_limit?: number }; Returns: Json };
      worker_expire_reservations: { Args: { p_limit?: number }; Returns: Json };
      worker_finish_notification: {
        Args: {
          p_error?: string;
          p_lease_token: string;
          p_notification: string;
          p_provider_message_id?: string;
          p_retry_safe?: boolean;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  api: {
    Enums: {},
  },
} as const;

-- Create fee statements and their charge rows atomically.
-- These invoker-rights functions retain the caller's auth.uid() so
-- RLS, school-id triggers, MFA restrictions and audit triggers still apply.

CREATE OR REPLACE FUNCTION public.admin_create_fee_statement(
    p_student_id uuid,
    p_academic_year text,
    p_term text,
    p_previous_balance numeric,
    p_due_date date,
    p_notes text,
    p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
    v_user_id uuid;
    v_school_id uuid;
    v_statement_id uuid;
    v_item record;
    v_description text;
    v_amount_text text;
    v_amount numeric;
    v_item_count integer;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required.';
    END IF;

    IF COALESCE(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Administrator MFA verification is required.';
    END IF;

    v_school_id := private.current_user_school_id();

    IF v_school_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.profiles AS administrator
        WHERE administrator.id = v_user_id
          AND administrator.role = 'admin'
          AND administrator.is_active IS TRUE
          AND administrator.school_id = v_school_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Active administrator access is required.';
    END IF;

    IF p_student_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.students AS student
        WHERE student.id = p_student_id
          AND student.school_id = v_school_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'The selected student is not in this school.';
    END IF;

    IF p_academic_year IS NULL
       OR btrim(p_academic_year) = ''
       OR char_length(btrim(p_academic_year)) > 20 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Enter a valid academic year.';
    END IF;

    IF p_term IS NULL OR p_term NOT IN ('Term 1', 'Term 2', 'Term 3') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Choose a valid academic term.';
    END IF;

    IF p_previous_balance IS NULL
       OR p_previous_balance < 0
       OR p_previous_balance::text IN ('NaN', 'Infinity', '-Infinity')
       OR p_previous_balance > 999999999999 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Enter a valid previous balance.';
    END IF;

    IF p_notes IS NOT NULL AND char_length(p_notes) > 2000 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Fee statement notes are too long.';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Fee charges must be supplied as a list.';
    END IF;

    v_item_count := jsonb_array_length(p_items);

    IF v_item_count < 1 OR v_item_count > 100 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Add between 1 and 100 fee charges.';
    END IF;

    FOR v_item IN
        SELECT value FROM jsonb_array_elements(p_items) AS supplied(value)
    LOOP
        IF jsonb_typeof(v_item.value) <> 'object' THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A fee charge contains invalid details.';
        END IF;

        v_description := btrim(COALESCE(v_item.value ->> 'description', ''));
        v_amount_text := COALESCE(v_item.value ->> 'amount', '');

        IF v_description = '' OR char_length(v_description) > 150 THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Each fee charge needs a description of 1 to 150 characters.';
        END IF;

        IF v_amount_text !~ '^[0-9]+(\.[0-9]{1,2})?$' THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Each fee charge must be a positive amount with at most two decimal places.';
        END IF;

        v_amount := v_amount_text::numeric;

        IF v_amount <= 0 OR v_amount > 999999999999 THEN
            RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Each fee charge must be a positive valid amount.';
        END IF;
    END LOOP;

    INSERT INTO public.fee_statements (
        student_id,
        academic_year,
        term,
        previous_balance,
        due_date,
        notes,
        created_by,
        school_id
    )
    VALUES (
        p_student_id,
        btrim(p_academic_year),
        p_term,
        p_previous_balance,
        p_due_date,
        NULLIF(btrim(COALESCE(p_notes, '')), ''),
        v_user_id,
        v_school_id
    )
    RETURNING id INTO v_statement_id;

    INSERT INTO public.fee_statement_items (
        statement_id,
        description,
        amount,
        school_id
    )
    SELECT
        v_statement_id,
        btrim(item.value ->> 'description'),
        (item.value ->> 'amount')::numeric,
        v_school_id
    FROM jsonb_array_elements(p_items) AS item(value);

    RETURN jsonb_build_object(
        'success', true,
        'statement_id', v_statement_id,
        'item_count', v_item_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_create_fee_statement(uuid, text, text, numeric, date, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_create_fee_statement(uuid, text, text, numeric, date, text, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_create_fee_statement(uuid, text, text, numeric, date, text, jsonb) TO authenticated;

COMMENT ON FUNCTION public.admin_create_fee_statement(uuid, text, text, numeric, date, text, jsonb)
IS 'Atomically creates a fee statement and its charge items for an active AAL2 administrator in the current school.';


-- Record a payment and refresh any linked parent reminder in one transaction.

CREATE OR REPLACE FUNCTION public.admin_record_fee_payment(
    p_statement_id uuid,
    p_amount numeric,
    p_payment_date date,
    p_payment_method text,
    p_reference text,
    p_notes text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
    v_user_id uuid;
    v_school_id uuid;
    v_statement record;
    v_payment_id uuid;
    v_charge_total numeric;
    v_paid_total numeric;
    v_outstanding numeric;
    v_method text;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required.';
    END IF;

    IF COALESCE(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Administrator MFA verification is required.';
    END IF;

    v_school_id := private.current_user_school_id();

    IF v_school_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.profiles AS administrator
        WHERE administrator.id = v_user_id
          AND administrator.role = 'admin'
          AND administrator.is_active IS TRUE
          AND administrator.school_id = v_school_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Active administrator access is required.';
    END IF;

    IF p_statement_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Select a valid fee statement.';
    END IF;

    IF p_amount IS NULL
       OR p_amount <= 0
       OR p_amount::text IN ('NaN', 'Infinity', '-Infinity')
       OR p_amount > 999999999999
       OR round(p_amount, 2) <> p_amount THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Enter a valid positive payment amount.';
    END IF;

    IF p_payment_date IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A payment date is required.';
    END IF;

    v_method := btrim(COALESCE(p_payment_method, ''));

    IF v_method NOT IN ('M-Pesa', 'Bank Transfer', 'Cash', 'Cheque', 'Other') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Choose a valid payment method.';
    END IF;

    IF p_reference IS NOT NULL AND char_length(p_reference) > 150 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'The payment reference is too long.';
    END IF;

    IF p_notes IS NOT NULL AND char_length(p_notes) > 2000 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Payment notes are too long.';
    END IF;

    SELECT id, student_id, previous_balance, school_id
    INTO v_statement
    FROM public.fee_statements
    WHERE id = p_statement_id
      AND school_id = v_school_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Fee statement not found in this school.';
    END IF;

    INSERT INTO public.fee_payments (
        statement_id,
        amount,
        payment_date,
        payment_method,
        reference_number,
        notes,
        recorded_by,
        school_id
    )
    VALUES (
        p_statement_id,
        p_amount,
        p_payment_date,
        v_method,
        NULLIF(btrim(COALESCE(p_reference, '')), ''),
        NULLIF(btrim(COALESCE(p_notes, '')), ''),
        v_user_id,
        v_school_id
    )
    RETURNING id INTO v_payment_id;

    SELECT COALESCE(SUM(amount), 0)
    INTO v_charge_total
    FROM public.fee_statement_items
    WHERE statement_id = p_statement_id
      AND school_id = v_school_id;

    SELECT COALESCE(SUM(amount), 0)
    INTO v_paid_total
    FROM public.fee_payments
    WHERE statement_id = p_statement_id
      AND school_id = v_school_id;

    v_outstanding := GREATEST(
        0,
        COALESCE(v_statement.previous_balance, 0) +
        COALESCE(v_charge_total, 0) -
        COALESCE(v_paid_total, 0)
    );

    UPDATE public.parent_fee_reminders
    SET
        amount = v_outstanding,
        status = CASE WHEN v_outstanding <= 0 THEN 'resolved' ELSE 'active' END,
        message = CASE
            WHEN v_outstanding <= 0
                THEN 'The fee balance for this statement has been fully paid.'
            ELSE 'The updated outstanding fee balance is KSh ' ||
                 to_char(v_outstanding, 'FM999,999,999,990.00') || '.'
        END
    WHERE statement_id = p_statement_id
      AND school_id = v_school_id;

    RETURN jsonb_build_object(
        'success', true,
        'payment_id', v_payment_id,
        'outstanding_balance', v_outstanding
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_record_fee_payment(uuid, numeric, date, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_record_fee_payment(uuid, numeric, date, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_record_fee_payment(uuid, numeric, date, text, text, text) TO authenticated;

COMMENT ON FUNCTION public.admin_record_fee_payment(uuid, numeric, date, text, text, text)
IS 'Atomically records a fee payment and refreshes linked parent fee reminders for an active AAL2 administrator in the current school.';

//! Fractional ranking math for Kanban column card ordering without dirtying whole columns in Git.

pub const ORDER_STEP: f64 = 1000.0;
pub const MIN_ORDER_GAP: f64 = 1e-6;

/// Returns the rank for appending a task to the bottom of a column.
pub fn append_order(existing_max: Option<f64>) -> f64 {
    match existing_max {
        Some(max) if max.is_finite() => max + ORDER_STEP,
        _ => ORDER_STEP,
    }
}

/// Returns the rank for placing a task before `first`, or `None` when the column needs rebalancing.
pub fn prepend_order(first: f64) -> Option<f64> {
    if !first.is_finite() || first <= MIN_ORDER_GAP {
        return None;
    }
    let candidate = first / 2.0;
    if candidate <= 0.0 || (first - candidate).abs() < MIN_ORDER_GAP {
        return None;
    }
    Some(candidate)
}

/// Returns the midpoint rank between `prev` and `next`, or `None` when the gap is too narrow and needs rebalancing.
pub fn between_order(prev: f64, next: f64) -> Option<f64> {
    if !prev.is_finite() || !next.is_finite() || next <= prev {
        return None;
    }
    if (next - prev) < MIN_ORDER_GAP {
        return None;
    }
    let mid = prev + (next - prev) / 2.0;
    if !mid.is_finite() || mid <= prev || mid >= next {
        return None;
    }
    Some(mid)
}

/// Computes evenly spaced column ranks (`1000.0, 2000.0, ...`) for rebalancing.
pub fn rebalance_orders(count: usize) -> Vec<f64> {
    (1..=count).map(|idx| (idx as f64) * ORDER_STEP).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn append_starts_at_step_and_increments() {
        assert_eq!(append_order(None), 1000.0);
        assert_eq!(append_order(Some(2500.0)), 3500.0);
    }

    #[test]
    fn prepend_halves_until_threshold() {
        assert_eq!(prepend_order(1000.0), Some(500.0));
        assert_eq!(prepend_order(1e-6), None);
        assert_eq!(prepend_order(0.0), None);
    }

    #[test]
    fn between_computes_midpoint_and_detects_collapse() {
        assert_eq!(between_order(1000.0, 2000.0), Some(1500.0));
        assert_eq!(between_order(2000.0, 1000.0), None);
        assert_eq!(between_order(1.0, 1.0 + 5e-7), None);

        let mid = between_order(1.0, 1.0 + 2e-6).expect("above threshold");
        assert!(mid > 1.0 && mid < 1.0 + 2e-6);
    }

    #[test]
    fn rebalance_produces_even_steps() {
        assert_eq!(rebalance_orders(0), Vec::<f64>::new());
        assert_eq!(rebalance_orders(3), vec![1000.0, 2000.0, 3000.0]);
    }
}

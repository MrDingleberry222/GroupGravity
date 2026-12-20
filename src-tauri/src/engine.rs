use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberConstraints {
    pub name: String,
    pub budget_min: Option<f64>,
    pub budget_max: Option<f64>,
    pub available_slots: Vec<String>,
    pub travel_limit_miles: Option<f64>,
    pub deal_breakers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanConstraints {
    pub name: String,
    pub cost_per_person: Option<f64>,
    pub time_slot: Option<String>,
    pub distance_miles: Option<f64>,
    pub traits: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryResult {
    pub name: String,
    pub status: String,
    pub passed: usize,
    pub failed: usize,
    pub unchecked: usize,
    pub explanations: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompatibilityResult {
    pub compatible: bool,
    pub has_deal_breaker_violation: bool,
    pub score: Option<f64>,
    pub passed_checks: usize,
    pub failed_checks: usize,
    pub unchecked_checks: usize,
    pub categories: Vec<CategoryResult>,
    pub summary: String,
}

pub fn evaluate(members: &[MemberConstraints], plan: &PlanConstraints) -> CompatibilityResult {
    let mut categories = Vec::new();
    let mut passed = 0usize;
    let mut failed = 0usize;
    let mut unchecked = 0usize;

    for (name, kind) in [
        ("Budget", "budget"),
        ("Availability", "availability"),
        ("Distance", "distance"),
        ("Deal-breakers", "deal_breakers"),
    ] {
        let mut category_passed = 0usize;
        let mut category_failed = 0usize;
        let mut category_unchecked = 0usize;
        let mut explanations = Vec::new();

        for member in members {
            match kind {
                "budget" => {
                    let Some(cost) = plan.cost_per_person else {
                        category_unchecked += 1;
                        explanations.push(format!("{}: plan cost is missing", member.name));
                        continue;
                    };
                    let (Some(min), Some(max)) = (member.budget_min, member.budget_max) else {
                        category_unchecked += 1;
                        explanations.push(format!("{}: budget is missing", member.name));
                        continue;
                    };
                    if cost >= min && cost <= max {
                        category_passed += 1;
                    } else {
                        category_failed += 1;
                        explanations.push(format!(
                            "{}: ${cost:.0} is outside ${min:.0}-${max:.0}",
                            member.name
                        ));
                    }
                }
                "availability" => {
                    let Some(slot) = &plan.time_slot else {
                        category_unchecked += 1;
                        explanations.push(format!("{}: plan time slot is missing", member.name));
                        continue;
                    };
                    if member.available_slots.is_empty() {
                        category_unchecked += 1;
                        explanations.push(format!("{}: availability is missing", member.name));
                    } else if member
                        .available_slots
                        .iter()
                        .any(|available| available == slot)
                    {
                        category_passed += 1;
                    } else {
                        category_failed += 1;
                        explanations.push(format!("{}: unavailable at {}", member.name, slot));
                    }
                }
                "distance" => {
                    let Some(distance) = plan.distance_miles else {
                        category_unchecked += 1;
                        explanations.push(format!("{}: plan distance is missing", member.name));
                        continue;
                    };
                    let Some(limit) = member.travel_limit_miles else {
                        category_unchecked += 1;
                        explanations.push(format!("{}: travel limit is missing", member.name));
                        continue;
                    };
                    if distance <= limit {
                        category_passed += 1;
                    } else {
                        category_failed += 1;
                        explanations.push(format!(
                            "{}: {:.1} mi exceeds {:.1} mi limit",
                            member.name, distance, limit
                        ));
                    }
                }
                "deal_breakers" => {
                    if member.deal_breakers.is_empty() {
                        category_unchecked += 1;
                        explanations.push(format!("{}: deal-breakers not submitted", member.name));
                        continue;
                    }
                    let violations: Vec<String> = member
                        .deal_breakers
                        .iter()
                        .filter(|breaker| {
                            plan.traits
                                .iter()
                                .any(|plan_trait| plan_trait.eq_ignore_ascii_case(breaker))
                        })
                        .cloned()
                        .collect();
                    if violations.is_empty() {
                        category_passed += 1;
                    } else {
                        category_failed += 1;
                        explanations.push(format!(
                            "{}: deal-breaker violated: {}",
                            member.name,
                            violations.join(", ")
                        ));
                    }
                }
                _ => {}
            }
        }

        passed += category_passed;
        failed += category_failed;
        unchecked += category_unchecked;

        let status = if category_failed > 0 {
            "failed"
        } else if category_unchecked > 0 {
            "unchecked"
        } else {
            "passed"
        };
        categories.push(CategoryResult {
            name: name.to_string(),
            status: status.to_string(),
            passed: category_passed,
            failed: category_failed,
            unchecked: category_unchecked,
            explanations,
        });
    }

    let checked = passed + failed;
    let mut score = if checked == 0 {
        None
    } else {
        Some((passed as f64 / checked as f64) * 100.0)
    };
    let deal_breaker_category = categories
        .iter()
        .find(|category| category.name == "Deal-breakers");
    let has_deal_breaker_violation = deal_breaker_category
        .map(|category| category.failed > 0)
        .unwrap_or(false);
    if has_deal_breaker_violation {
        score = Some(score.unwrap_or_default().min(49.0));
    }
    let compatible = !has_deal_breaker_violation && failed == 0 && unchecked == 0;
    let summary = if has_deal_breaker_violation {
        "A mandatory deal-breaker is violated; this plan is not compatible."
    } else if failed > 0 {
        "The plan has constraint failures and needs a compromise."
    } else if unchecked > 0 {
        "The plan is partially checked because information is missing."
    } else {
        "This plan passes all submitted mandatory constraints."
    };

    CompatibilityResult {
        compatible,
        has_deal_breaker_violation,
        score,
        passed_checks: passed,
        failed_checks: failed,
        unchecked_checks: unchecked,
        categories,
        summary: summary.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn member(name: &str) -> MemberConstraints {
        MemberConstraints {
            name: name.to_string(),
            budget_min: Some(20.0),
            budget_max: Some(40.0),
            available_slots: vec!["Sat 6p".to_string()],
            travel_limit_miles: Some(10.0),
            deal_breakers: vec!["loud".to_string()],
        }
    }

    #[test]
    fn budget_uses_inclusive_range() {
        let members = vec![member("A")];
        let plan = PlanConstraints {
            name: "Dinner".to_string(),
            cost_per_person: Some(40.0),
            time_slot: Some("Sat 6p".to_string()),
            distance_miles: Some(5.0),
            traits: vec![],
        };
        let result = evaluate(&members, &plan);
        assert!(result.compatible);
    }

    #[test]
    fn deal_breaker_prevents_compatibility() {
        let members = vec![member("A")];
        let plan = PlanConstraints {
            name: "Club".to_string(),
            cost_per_person: Some(30.0),
            time_slot: Some("Sat 6p".to_string()),
            distance_miles: Some(5.0),
            traits: vec!["loud".to_string()],
        };
        let result = evaluate(&members, &plan);
        assert!(!result.compatible);
        assert!(result.has_deal_breaker_violation);
        assert!(result.score.unwrap() <= 49.0);
    }

    #[test]
    fn missing_information_is_unchecked() {
        let members = vec![MemberConstraints {
            name: "A".to_string(),
            budget_min: None,
            budget_max: None,
            available_slots: vec![],
            travel_limit_miles: None,
            deal_breakers: vec![],
        }];
        let plan = PlanConstraints {
            name: "Unknown".to_string(),
            cost_per_person: None,
            time_slot: None,
            distance_miles: None,
            traits: vec![],
        };
        let result = evaluate(&members, &plan);
        assert!(!result.compatible);
        assert!(result.unchecked_checks > 0);
    }
}

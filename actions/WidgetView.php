<?php declare(strict_types = 0);


namespace Modules\HostAndGroupNavigator\Actions;

use API,
	CArrayHelper,
	CControllerDashboardWidgetView,
	CControllerResponseData,
	CProfile,
	CSeverityHelper;

use Modules\HostAndGroupNavigator\Includes\{
	CWidgetFieldHostGrouping,
	WidgetForm
};

class WidgetView extends CControllerDashboardWidgetView {

	protected function init(): void {
		parent::init();

		$this->addValidationRules([
			'with_config' =>	'in 1',
			'widgetid' =>		'db widget.widgetid',
			'fields' =>			'array'
		]);
	}

	protected function doAction(): void {
		// Toggle-off sentinel: Top items / RME Table / Host navigator broadcast '000000' on _hostid(s) /
		// _hostgroupid(s) when the user re-clicks the active row/group to deselect it. API_IDS validation
		// collapses that to 0 by the time it reaches here. Treat any zero id as "nothing on this channel" -
		// strip and fall back to whatever other host scope is still populated - instead of literally
		// filtering to a non-existent id. Real host/group ids are never 0.
		foreach (['override_hostid', 'hostids', 'groupids'] as $f) {
			if (array_key_exists($f, $this->fields_values) && is_array($this->fields_values[$f])) {
				$this->fields_values[$f] = array_values(array_filter(
					$this->fields_values[$f],
					static fn($id): bool => $id != 0
				));
			}
		}

		$data = [
			'name' => $this->getInput('name', $this->widget->getDefaultName()),
			'user' => [
				'debug_mode' => $this->getDebugMode()
			],
			'vars' => $this->getHosts()
		];

		if ($this->hasInput('with_config')) {
			$data['vars']['config'] = $this->getConfig($this->hasInput('widgetid')
				? $this->getInput('widgetid')
				: null
			);
		}

		// Expanded-group state rides EVERY response, not just the with_config first load:
		// each refresh rebuilds the tree and must know which groups to keep open.
		$data['vars']['open_groups'] = $this->getOpenGroups($this->hasInput('widgetid')
			? $this->getInput('widgetid')
			: null
		);

		// Last-selection memory (see actions/SelectionStore.php): global per-user profile keys,
		// shared across dashboards and navigator variants. The client applies them on load only
		// when the stored id exists in this widget's current scope and 'no_select_first_entry'
		// is off.
		$data['vars']['last_selection'] = [
			'hostid' => CProfile::get('web.navigator.last.hostid', ''),
			'hostgroupid' => CProfile::get('web.navigator.last.hostgroupid', '')
		];

		// CSRF token scoped to the selection-store action. The generic 'widget' token is enough
		// for core controllers (per-segment CSRF fallback) but module-namespaced controllers are
		// checked against the full action name only (CController::checkCsrfToken), so an
		// action-scoped token is required there. Issued for both variants for symmetry.
		$data['vars']['selection_csrf'] = \CCsrfTokenHelper::get('widget.hostandgrpnavigatorrme.selection');

		$this->setResponse(new CControllerResponseData($data));
	}

	/**
	 * Per-host worst problem severity over the widget's group scope.
	 * Suppression and severity rules match the badge fetch; scope is the group
	 * filter only (wider than the host filters - callers intersect via host.get).
	 *
	 * @return array  hostid => ['severity' => int, 'count' => int (at that severity)]
	 */
	private function getHostProblemSeverities(?array $groupids): array {
		$problems = API::Problem()->get([
			'output' => ['objectid', 'severity'],
			'source' => EVENT_SOURCE_TRIGGERS,
			'object' => EVENT_OBJECT_TRIGGER,
			'groupids' => $groupids,
			'suppressed' => $this->fields_values['problems'] == WidgetForm::PROBLEMS_UNSUPPRESSED ? false : null,
			'severities' => $this->fields_values['severities'] ?: null,
			'symptom' => false
		]);

		if (!$problems) {
			return [];
		}

		$triggers = API::Trigger()->get([
			'output' => [],
			'selectHosts' => ['hostid'],
			'triggerids' => array_unique(array_column($problems, 'objectid')),
			'skipDependent' => true,
			'monitored' => true,
			'preservekeys' => true
		]);

		$map = [];

		foreach ($problems as $problem) {
			if (!array_key_exists($problem['objectid'], $triggers)) {
				continue;
			}

			$severity = (int) $problem['severity'];

			foreach ($triggers[$problem['objectid']]['hosts'] as $trigger_host) {
				$hostid = $trigger_host['hostid'];

				if (!array_key_exists($hostid, $map) || $severity > $map[$hostid]['severity']) {
					$map[$hostid] = ['severity' => $severity, 'count' => 1];
				}
				elseif ($severity == $map[$hostid]['severity']) {
					$map[$hostid]['count']++;
				}
			}
		}

		return $map;
	}

	private function getHosts(): array {
		$no_data = [
			'hosts' => [],
			'is_limit_exceeded' => false,
			'maintenances' => []
		];

		$override_hostid = $this->fields_values['override_hostid'] ? $this->fields_values['override_hostid'][0] : '';

		if ($override_hostid === '' && $this->isTemplateDashboard()) {
			return $no_data;
		}

		if (!$this->isTemplateDashboard() && $override_hostid === '') {
			// Safe default: an unscoped widget lists nothing. An override host IS a scope
			// (it bypasses every filter below), so it must not trip this gate.
			$c_flds = $this->fields_values;
			if (!$c_flds['groupids'] && !$c_flds['hosts'] && !$c_flds['host_tags'] && !$c_flds['host_groups_only']) {
				return $no_data;
			}
		}

		$is_show_in_maintenance_on = $this->fields_values['maintenance'] == 1;

		$output = $is_show_in_maintenance_on
			? ['hostid', 'name', 'status', 'maintenanceid', 'maintenance_status', 'groupid']
			: ['hostid', 'name', 'groupid'];

		$group_by_host_groups = false;
		$group_by_severity = $this->fields_values['problems'] != WidgetForm::PROBLEMS_NONE;
		$tags_to_keep = [];

		foreach ($this->fields_values['group_by'] as $group_by_attribute) {
			switch ($group_by_attribute['attribute']) {
				case CWidgetFieldHostGrouping::GROUP_BY_TAG_VALUE:
					$tags_to_keep[] = $group_by_attribute['tag_name'];
					break;
				case CWidgetFieldHostGrouping::GROUP_BY_HOST_GROUP:
					$group_by_host_groups = true;
					break;
				case CWidgetFieldHostGrouping::GROUP_BY_SEVERITY:
					$group_by_severity = true;
					break;
			}
		}

		$hosts = [];
		$groupids = $this->fields_values['groupids']
			? getSubGroups($this->fields_values['groupids'])
			: null;

		$exclude_groupids = $this->fields_values['exclude_groupids']
			? getSubGroups($this->fields_values['exclude_groupids'])
			: null;

		$order_by_severity = $override_hostid === '' && !$this->isTemplateDashboard()
			&& $this->fields_values['problems'] != WidgetForm::PROBLEMS_NONE
			&& ($this->fields_values['order_by'] ?? WidgetForm::ORDER_BY_NAME) == WidgetForm::ORDER_BY_SEVERITY;

		// Name ordering needs no problem data, so unlike severity ordering this is not gated
		// on the Show problems mode.
		$order_by_name_desc = $override_hostid === '' && !$this->isTemplateDashboard()
			&& ($this->fields_values['order_by'] ?? WidgetForm::ORDER_BY_NAME) == WidgetForm::ORDER_BY_NAME_DESC;

		$problems_only = $override_hostid === '' && !$this->isTemplateDashboard()
			&& $this->fields_values['problems'] != WidgetForm::PROBLEMS_NONE
			&& !empty($this->fields_values['problems_only']);

		// Worst-severity map for ordering/filtering: scoped by the group filter only
		// (wider than the host filters the host query below intersects), suppression
		// and severity rules identical to the badge fetch.
		$severity_map = ($order_by_severity || $problems_only)
			? $this->getHostProblemSeverities($groupids)
			: [];

		$severity_scope_exceeded = false;

		if ($problems_only && !$severity_map) {
			return $no_data;
		}

		if ($override_hostid === '' && !$this->isTemplateDashboard()) {
			// Name patterns are resolved in a scope-only pass: 'searchByAny' ORs the
			// patterns together, but the API also ORs 'search' against 'filter' under
			// that flag, so sharing one query with the status/maintenance filter turns
			// the filter off (and dilutes the pattern scope). Same two-pass shape as
			// the stock host navigator.
			$search_names = in_array('*', $this->fields_values['hosts'], true)
				? null
				: ($this->fields_values['hosts'] ?: null);

			$scope_hostids = null;

			if ($search_names !== null) {
				$scope_hostids = array_keys(API::Host()->get([
					'output' => [],
					'groupids' => $groupids,
					'evaltype' => $this->fields_values['host_tags_evaltype'],
					'tags' => $this->fields_values['host_tags'] ?: null,
					'inheritedTags' => true,
					'search' => ['name' => $search_names],
					'searchByAny' => true,
					'searchWildcardsEnabled' => true,
					'preservekeys' => true
				]));

				if (!$scope_hostids) {
					return $no_data;
				}
			}
			
			$host_query_params = [
				'output' => $output,
				'hostids' => $scope_hostids,
				'groupids' => $groupids,
				'evaltype' => $this->fields_values['host_tags_evaltype'],
				'tags' => $this->fields_values['host_tags'] ?: null,
				// Template-inherited tags count as host tags for the filter (and for grouping via
				// selectInheritedTags below) - supported by host.get on 7.4 and 8.0 alike.
				'inheritedTags' => true,
				'severities' => $this->fields_values['severities'] ?: null,
				'filter' => [
					'status' => $this->fields_values['status'] == WidgetForm::HOST_STATUS_ANY
						? null
						: $this->fields_values['status'],
					'maintenance_status' => $is_show_in_maintenance_on ? null : HOST_MAINTENANCE_STATUS_OFF
				],
				'selectHostGroups' => ($group_by_host_groups || $this->fields_values['host_groups_only']
						|| $exclude_groupids)
					? ['groupid', 'name']
					: null,
				'selectTags' => $tags_to_keep ? ['tag', 'value'] : null,
				'selectedInheritedTags' => $tags_to_keep ? ['tag', 'value'] : null,
				'sortfield' => 'name',
				// Descending name order flips the fetch too: the show_lines limit below is a
				// window on this query, so it must be cut from the descending end of the list.
				'sortorder' => $order_by_name_desc ? ZBX_SORT_DOWN : ZBX_SORT_UP
			];

			if ($problems_only) {
				// Pre-limit filter: the host population IS the problem-bearing set, so
				// the limit and its truncation note count what the board actually shows.
				$host_query_params['hostids'] = $scope_hostids === null
					? array_keys($severity_map)
					: array_values(array_intersect($scope_hostids, array_keys($severity_map)));

				if (!$host_query_params['hostids']) {
					return $no_data;
				}
			}

			// When grouping by host groups only, we need all hosts to accurately count unique
			// groups before applying the group-level limit. Otherwise, cap at show_lines + 1
			// so we can detect if the host limit is exceeded. A name-ordered API limit would
			// truncate before the severity sort, so in severity order over the filtered
			// (bounded) population the limit is applied after sorting instead.
			if (!$this->fields_values['host_groups_only'] && !($order_by_severity && $problems_only)) {
				$host_query_params['limit'] = $this->fields_values['show_lines'] + 1;
			}

			$hosts = API::Host()->get($host_query_params);

			if (!$hosts) {
				return $no_data;
			}

			if ($order_by_severity && !$problems_only && !$this->fields_values['host_groups_only']) {
				// The base query is name-limited; union in the scope-filtered
				// problem-bearing hosts (bounded by active problems) so the worst host
				// can never be cut by name-order truncation.
				$severity_scope_exceeded = count($hosts) > $this->fields_values['show_lines'];

				if ($severity_map) {
					// The union query keeps the pattern scope: problem hosts outside it
					// must not ride in
					$problem_hostids = $scope_hostids === null
						? array_keys($severity_map)
						: array_values(array_intersect($scope_hostids, array_keys($severity_map)));
					
					$problem_hosts = $problem_hostids
						? API::Host()->get(
							['hostids' => $problem_hostids]
								+ array_diff_key($host_query_params, ['limit' => true, 'hostids' => true])
						)
						: [];

					$hosts_by_id = [];

					foreach (array_merge($hosts, $problem_hosts) as $host) {
						$hosts_by_id[$host['hostid']] = $host;
					}

					$hosts = array_values($hosts_by_id);
				}
			}
		}
		elseif ($override_hostid !== '') {
			$hosts = API::Host()->get([
				'output' => $output,
				'hostids' => [$override_hostid],
				'severities' => $this->fields_values['severities'] ?: null,
				'filter' => [
					'maintenance_status' => $is_show_in_maintenance_on ? null : HOST_MAINTENANCE_STATUS_OFF
				],
				'selectHostGroups' => $group_by_host_groups ? ['groupid', 'name'] : null,
				'selectTags' => $tags_to_keep ? ['tag', 'value'] : null,
				'selectInheritedTags' => $tags_to_keep ? ['tag', 'value'] : null
			]);
		}

		if (!$hosts) {
			return $no_data;
		}

		if ($exclude_groupids) {
			foreach ($hosts as $host_index => $host) {
				$hostgroups = [];
				if (isset($host['hostgroups']) && is_array($host['hostgroups'])) {
					foreach ($host['hostgroups'] as &$hg) {
						if (in_array($hg['groupid'], $exclude_groupids)) {
							unset($hg['groupid']);
						}
						else {
							$hostgroups[] = $hg;
							unset($hg);
						}
						$hosts[$host_index]['hostgroups'] = $hostgroups;
					}

					// A host with no membership left is excluded itself - flat
					// mode renders hosts without consulting groups, so the
					// membership trim alone would leave it listed.
					if (!$hostgroups) {
						unset($hosts[$host_index]);
					}
				}
			}

			$hosts = array_values($hosts);

			// The membership list was only fetched here for the exclusion trim. The flat
			// path must not see it: the client treats a host carrying 'hostgroups' as a
			// grouped-tree node and dereferences a parent that does not exist.
			if (!$group_by_host_groups && !$this->fields_values['host_groups_only']) {
				foreach ($hosts as &$host) {
					unset($host['hostgroups']);
				}
				unset($host);
			}
		}

		if ($order_by_severity) {
			// Worst severity first, count at that severity then natural name as
			// tiebreaks; hosts without matching problems keep name order at the end
			// (directional-sort rule: no-data entries trail).
			usort($hosts, static function (array $a, array $b) use ($severity_map): int {
				$pa = $severity_map[$a['hostid']] ?? null;
				$pb = $severity_map[$b['hostid']] ?? null;

				if ($pa === null || $pb === null) {
					return (($pa === null) <=> ($pb === null)) ?: strnatcasecmp($a['name'], $b['name']);
				}

				return ($pb['severity'] <=> $pa['severity'])
					?: ($pb['count'] <=> $pa['count'])
					?: strnatcasecmp($a['name'], $b['name']);
			});
			$hosts = array_values($hosts);
		}
		elseif ($order_by_name_desc) {
			// Exact mirror of the ascending path's collation
			usort($hosts, static fn(array $a, array $b): int => strnatcasecmp($b['name'], $a['name']));
		}
		else {
			CArrayHelper::sort($hosts, ['name']);
			$hosts = array_values($hosts);
		}

		$hostgroup_names = [];
		foreach ($hosts as $host) {
			if (isset($host['hostgroups']) && is_array($host['hostgroups'])) {
				foreach ($host['hostgroups'] as $hostgroup) {
					if (isset($hostgroup['name']) && strpos($hostgroup['name'], '/')) {
						$last_pos = strrpos($hostgroup['name'], '/');
						$hostgroup_names[] = substr($hostgroup['name'], 0, $last_pos);
					}
				}
			}
		}
		$unique_hostgroup_names = array_unique($hostgroup_names);

		$hostgroups_to_check = [];

		foreach ($unique_hostgroup_names as $input) {
			$parts = explode('/', $input);
			$current_path = '';

			foreach ($parts as $part) {
				if ($current_path !== '') {
					$current_path .= '/';
				}
				$current_path .= $part;
				$hostgroups_to_check[] = $current_path;
			}
		}

		// Only the grouping paths consume this lookup - and an empty name list would be
		// dropped by the API's filter handling, degenerating the call into a fetch of
		// every visible host group.
		$all_hostgroups = [];

		if (($group_by_host_groups || $this->fields_values['host_groups_only']) && $hostgroups_to_check) {
			$all_hostgroups = API::Hostgroup()->get([
				'output' => ['groupid', 'name'],
				'filter' => [
					'name' => array_values($hostgroups_to_check)
				]
			]);
		}

		if ($group_by_host_groups) {
			foreach ($hosts as &$host) {
				$extra_groups = [];

				foreach ($host['hostgroups'] as $hostgroup) {
					foreach ($all_hostgroups as $group) {
						if ($this->isPathAncestorOrSelf($hostgroup['name'], $group['name'])) {
							$extra_groups[] = $group;
						}
					}
				}
				$host['extra_groups'] = $extra_groups;
			}
			unset($host);
		}

		$is_limit_exceeded = false;
		$group_count = null;

		if (!$this->isTemplateDashboard()) {
			if ($this->fields_values['host_groups_only']) {
				// Count unique groups from direct host memberships only.
				// extra_groups are tree display scaffolding and must not affect the limit.
				$unique_groupids = [];

				foreach ($hosts as $host) {
					foreach ($host['hostgroups'] ?? [] as $group) {
						if ($groupids === null || in_array($group['groupid'], $groupids)) {
							$unique_groupids[$group['groupid']] = true;
						}
					}
				}

				$group_limit = $this->fields_values['show_lines_groups'];

				if (count($unique_groupids) > $group_limit) {
					$is_limit_exceeded = true;
					$group_count = $group_limit;

					// Build a deduplicated, name-sorted map of direct-membership groups only,
					// then slice to the allowed limit to determine which groups survive.
					$all_visible_groups = [];

					foreach ($hosts as $host) {
						foreach ($host['hostgroups'] ?? [] as $group) {
							if ($groupids === null || in_array($group['groupid'], $groupids)) {
								$all_visible_groups[$group['groupid']] = $group;
							}
						}
					}

					// Natural case-insensitive order, matching the client's rendered sort -
					// the limit slice and the display must agree on the boundary.
					usort($all_visible_groups, static fn($a, $b) => strnatcasecmp($a['name'], $b['name']));

					$kept_groupids = array_flip(
						array_column(array_slice($all_visible_groups, 0, $group_limit), 'groupid')
					);

					// Drop hosts that have no direct membership in any kept group.
					$hosts = array_values(
						array_filter($hosts, static function(array $host) use ($kept_groupids): bool {
							foreach ($host['hostgroups'] ?? [] as $group) {
								if (isset($kept_groupids[$group['groupid']])) {
									return true;
								}
							}

							return false;
						})
					);

					// Trim each host's direct memberships to only kept groups, then rebuild
					// extra_groups from scratch so parent hierarchy nodes aren't orphaned.
					foreach ($hosts as &$host) {
						$host['hostgroups'] = array_values(
							array_filter($host['hostgroups'] ?? [], static fn($g) => isset($kept_groupids[$g['groupid']]))
						);

						$extra_groups = [];

						foreach ($host['hostgroups'] as $hostgroup) {
							foreach ($all_hostgroups as $group) {
								if ($this->isPathAncestorOrSelf($hostgroup['name'], $group['name'])) {
									$extra_groups[$group['groupid']] = $group;
								}
							}
						}

						$host['extra_groups'] = array_values($extra_groups);
					}
					unset($host);
				}
			}
			elseif ($order_by_severity) {
				// Severity mode caps after the sort (the union can exceed by more than
				// one row); a full name-limited base query also means matching hosts
				// exist beyond the fetch window even when the union fits.
				if (count($hosts) > $this->fields_values['show_lines']) {
					$is_limit_exceeded = true;
					$hosts = array_slice($hosts, 0, $this->fields_values['show_lines']);
				}
				elseif ($severity_scope_exceeded) {
					$is_limit_exceeded = true;
				}
			}
			elseif (count($hosts) > $this->fields_values['show_lines']) {
				$is_limit_exceeded = true;
				array_pop($hosts);
			}
		}

		if ($group_by_severity) {
			$triggers = API::Trigger()->get([
				'output' => [],
				'selectHosts' => ['hostid'],
				'hostids' => array_column($hosts, 'hostid'),
				'skipDependent' => true,
				'monitored' => true,
				// Only triggers currently in problem state can carry the problems counted below.
				'filter' => ['value' => TRIGGER_VALUE_TRUE],
				'preservekeys' => true
			]);

			$problems = API::Problem()->get([
				'output' => ['eventid', 'objectid', 'severity'],
				'source' => EVENT_SOURCE_TRIGGERS,
				'object' => EVENT_OBJECT_TRIGGER,
				'objectids' => array_keys($triggers),
				'suppressed' => $this->fields_values['problems'] == WidgetForm::PROBLEMS_UNSUPPRESSED ? false : null,
				'severities' => $this->fields_values['severities'] ?: null,
				'symptom' => false
			]);

			$host_problems = [];

			foreach ($problems as $problem) {
				foreach ($triggers[$problem['objectid']]['hosts'] as $trigger_host) {
					$host_problems[$trigger_host['hostid']][$problem['severity']][$problem['eventid']] = true;
				}
			}
		}

		$maintenanceids = [];

		if ($group_by_severity || $is_show_in_maintenance_on || $tags_to_keep || $group_by_host_groups) {
			foreach ($hosts as &$host) {
				if ($tags_to_keep) {
					// Template-inherited tags count as host tags for grouping; dedupe by exact
					// {tag, value} pair. Inline merge - the 8.0 core helper for this does not
					// exist on 7.4
					$pairs = [];

					foreach (array_merge($host['inheritedTags'] ?? [], $host['tags'] ?? []) as $tag) {
						$pairs[$tag['tag']."\x1f".$tag['value']] = ['tag' => $tag['tag'], 'value' => $tag['value']];
					}

					unset($host['inheritedTags']);
					
					$host['tags'] = array_values(array_filter($host['tags'], function($tag) use ($tags_to_keep) {
						return in_array($tag['tag'], $tags_to_keep, true);
					}));
				}

				if ($group_by_severity) {
					$host['problem_count'] = array_fill(TRIGGER_SEVERITY_NOT_CLASSIFIED, TRIGGER_SEVERITY_COUNT, 0);

					if ($host_problems && array_key_exists($host['hostid'], $host_problems)) {
						foreach ($host_problems[$host['hostid']] as $severity => $problems) {
							$host['problem_count'][$severity] = count($problems);
						}
					}
				}

				if ($is_show_in_maintenance_on) {
					if ($host['status'] == HOST_STATUS_MONITORED
							&& $host['maintenance_status'] == HOST_MAINTENANCE_STATUS_ON) {
						$maintenanceids[$host['maintenanceid']] = true;
					}
					else {
						unset($host['maintenanceid']);
					}
					unset($host['maintenance_status'], $host['status']);
				}

				if ($group_by_host_groups && $override_hostid === '' && !$this->isTemplateDashboard()
						&& $groupids !== null) {
					$host['hostgroups'] = array_values(
						array_filter($host['hostgroups'], function($group) use ($groupids) {
							return in_array($group['groupid'], $groupids);
						})
					);
				}
			}
			unset($host);
		}

		if ($maintenanceids) {
			$maintenances = API::Maintenance()->get([
				'output' => ['name', 'maintenance_type', 'description', 'groupid'],
				'maintenanceids' => array_keys($maintenanceids),
				'preservekeys' => true
			]);

			foreach ($maintenances as &$maintenance) {
				$maintenance['maintenance_type'] = (int) $maintenance['maintenance_type'];

				unset($maintenance['maintenanceid']);
			}
			unset($maintenance);
		}
		else {
			$maintenances = [];
		}

		return [
			'hosts' => $hosts,
			'is_limit_exceeded' => $is_limit_exceeded,
			'maintenances' => $maintenances,
			'group_count' => $group_count
		];
	}

	private function getOpenGroups(?string $widgetid): array {
		$open_groups = [];

		if ($widgetid !== null) {
			$open_groupids = CProfile::findByIdxPattern('web.dashboard.widget.open.%', $widgetid);

			foreach ($open_groupids as $open_groupid) {
				$open_group = CProfile::get($open_groupid, null, $widgetid);

				if ($open_group !== null) {
					$open_groups[] = $open_group;
				}
			}
		}

		return $open_groups;
	}

	private function getConfig(?string $widgetid = null): array {
		$open_groups = $this->getOpenGroups($widgetid);

		$severities = [];

		if ($this->fields_values['problems'] != WidgetForm::PROBLEMS_NONE
				|| in_array(CWidgetFieldHostGrouping::GROUP_BY_SEVERITY,
					array_column($this->fields_values['group_by'], 'attribute')
				)) {
			$severities = CSeverityHelper::getSeverities();

			foreach ($severities as &$severity) {
				$severity['status_style'] = CSeverityHelper::getStatusStyle($severity['value']);
			}
			unset($severity);
		}

		return [
			'group_by' => $this->fields_values['group_by'],
			'open_groups' => $open_groups,
			'show_problems' => $this->fields_values['problems'] != WidgetForm::PROBLEMS_NONE,
			'severities' => $severities,
			'host_groups_only' => $this->fields_values['host_groups_only']
		];
	}

	private function isPathAncestorOrSelf($group_name, $ancestor_name) {
		// Ancestor = full '/'-separated path prefix: 'Berlin' is an ancestor of
		// 'Berlin/x'; 'Lin' is not (substring matches attached unrelated trees).
		return $group_name === $ancestor_name
			|| strpos($group_name, $ancestor_name.'/') === 0;
	}
}

<?php declare(strict_types = 0);


namespace Modules\HostAndGroupNavigator\Actions;

use CController,
	CControllerResponseData,
	CProfile;

/**
 * Persist the user's last navigator selection (host / host group) in the user profile.
 *
 * The keys are global per user (no idx2) and deliberately shared across dashboards and
 * navigator variants, so the last clicked host / host group carries from page to page:
 *
 *   web.navigator.last.hostid
 *   web.navigator.last.hostgroupid
 *
 * Each input field is optional and handled independently: a non-empty numeric value is
 * stored, an empty value clears the key (deselect). A group deselect therefore clears
 * only the group key and leaves the host key untouched.
 */
class SelectionStore extends CController {

	protected function init(): void {
		$this->setPostContentType(self::POST_CONTENT_TYPE_JSON);
	}

	protected function checkInput(): bool {
		$fields = [
			'hostid' =>		'string',
			'hostgroupid' =>	'string'
		];

		$ret = $this->validateInput($fields);

		if (!$ret) {
			$this->setResponse(
				new CControllerResponseData(['main_block' => json_encode([
					'error' => [
						'messages' => array_column(get_and_clear_messages(), 'message')
					]
				])])
			);
		}

		return $ret;
	}

	protected function checkPermissions(): bool {
		return $this->getUserType() >= USER_TYPE_ZABBIX_USER;
	}

	protected function doAction(): void {
		$keys = [
			'hostid' => 'web.navigator.last.hostid',
			'hostgroupid' => 'web.navigator.last.hostgroupid'
		];

		foreach ($keys as $field => $idx) {
			if (!$this->hasInput($field)) {
				continue;
			}

			$value = $this->getInput($field);

			if ($value !== '' && ctype_digit($value)) {
				CProfile::update($idx, $value, PROFILE_TYPE_STR);
			}
			else {
				CProfile::delete($idx);
			}
		}

		$this->setResponse(new CControllerResponseData(['main_block' => json_encode([])]));
	}
}

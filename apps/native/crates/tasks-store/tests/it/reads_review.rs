//! NT-5 review: the grant feed reads an unknown resource type laxly, as `normalizeAccessChangeResource`
//! does: a type this build doesn't know means "check everything", never "nothing to check".

use moduo_contracts::vocab::AccessChangeResource;

#[test]
fn an_unknown_resource_type_reads_as_workspace() {
    assert_eq!(
        AccessChangeResource::normalize("project"),
        AccessChangeResource::Workspace
    );
    assert_eq!(
        AccessChangeResource::normalize("task"),
        AccessChangeResource::Task
    );
}

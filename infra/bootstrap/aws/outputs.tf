output "aws_role_arn" {
  description = "GitHub variable AWS_ROLE_ARN (role assumed via OIDC, not a secret)."
  value       = aws_iam_role.github.arn
}

output "aws_region" {
  description = "GitHub variable AWS_REGION."
  value       = var.region
}

output "aws_tfstate_bucket" {
  description = "GitHub variable AWS_TFSTATE_BUCKET."
  value       = aws_s3_bucket.tfstate.bucket
}

output "aws_account_id" {
  value = local.account_id
}

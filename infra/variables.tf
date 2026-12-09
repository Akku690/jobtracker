variable "name" {
  type    = string
  default = "jobtrackr"
}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "allowed_http_cidrs" {
  description = "Restrict this to trusted ingress ranges in production."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "database_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

variable "database_username" {
  type      = string
  sensitive = true
}

variable "database_password" {
  type      = string
  sensitive = true
}
